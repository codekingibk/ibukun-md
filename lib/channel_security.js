/**
 * lib/channel_security.js — Optional WhatsApp Channel follow-verification gate for IBUKUN MD.
 *
 * This module is DISABLED by default. It only activates when:
 *   1. global.channelSecurityEnabled === true (runtime config / CHANNEL_SECURITY_ENABLED=true), AND
 *   2. two channels are configured through env:
 *        CHANNEL_1_JID / CHANNEL_1_CODE / CHANNEL_1_URL / CHANNEL_1_NAME
 *        CHANNEL_2_JID / CHANNEL_2_CODE / CHANNEL_2_URL / CHANNEL_2_NAME
 *
 * When active, non-admin users must follow both configured channels before using commands,
 * and can verify with `.verif`. Owners and group admins bypass the gate.
 */
'use strict'

const fs = require('fs')
const path = require('path')
const { normalizeNumber, getConfiguredOwners, isCreator, isOwner } = require('./identity_guard')

const DB_DIR = path.resolve(__dirname, '..', 'database')
const DB_PATH = path.join(DB_DIR, 'channel_security.json')
const CACHE_TTL_DAYS = 7
const ALLOW_GROUP_ADMINS = true

const STATUS = Object.freeze({
  FOLLOWED: 'FOLLOWED',
  PARTIALLY_FOLLOWED: 'PARTIALLY_FOLLOWED',
  NOT_FOLLOWED: 'NOT_FOLLOWED',
  CHECK_FAILED: 'CHECK_FAILED',
})

function extractChannelCode(urlOrCode) {
  if (!urlOrCode) return ''
  const raw = String(urlOrCode).trim()
  if (!raw) return ''
  const match = raw.match(/https?:\/\/(?:www\.)?whatsapp\.com\/channel\/([A-Za-z0-9_-]+)/i)
  if (match && match[1]) return match[1]
  return raw.replace(/^\/+|\/+$/g, '')
}

function readChannel(index, fallbackName) {
  const prefix = `CHANNEL_${index}_`
  const url = String(process.env[`${prefix}URL`] || '').trim()
  const code = extractChannelCode(process.env[`${prefix}CODE`] || url)
  const jid = String(process.env[`${prefix}JID`] || '').trim()
  if (!url && !code && !jid) return null
  return Object.freeze({
    id: `channel_${index}`,
    name: String(process.env[`${prefix}NAME`] || fallbackName),
    code,
    jid,
    url: url || (code ? `https://whatsapp.com/channel/${code}` : ''),
  })
}

const OFFICIAL_CHANNELS = Object.freeze(
  [readChannel(1, 'Channel 1'), readChannel(2, 'Channel 2')].filter(Boolean)
)

function isChannelSecurityActive() {
  return global.channelSecurityEnabled === true && OFFICIAL_CHANNELS.length === 2
}

function logChannelDiagnostic(level, message, details = {}) {
  try {
    const prefix = '[CHANNEL_SECURITY]'
    const payload = details && Object.keys(details).length ? ` ${JSON.stringify(details)}` : ''
    if (level === 'error') console.error(`${prefix} ${message}${payload}`)
    else if (level === 'warn') console.warn(`${prefix} ${message}${payload}`)
    else console.log(`${prefix} ${message}${payload}`)
  } catch {}
}

function getMandatoryChannels() {
  return OFFICIAL_CHANNELS
}

function buildBlockedMessage() {
  const [ch1, ch2] = OFFICIAL_CHANNELS
  if (!ch1 || !ch2) return 'Channel verification is not enabled on this bot.'
  return `🔒 *Access restricted — ${global.botname || 'IBUKUN MD'}*

To use bot commands, follow both official WhatsApp channels first.

╭─「 *Required channels* 」
│
│ ① *${ch1.name}*
│ ${ch1.url}
│
│ ② *${ch2.name}*
│ ${ch2.url}
│
╰────────────────

Once you have followed both, type \`.verif\` to unlock access.`
}

function buildPartialMessage(statusInfo = null) {
  const [ch1, ch2] = OFFICIAL_CHANNELS
  if (!ch1 || !ch2) return 'Channel verification is not enabled on this bot.'
  const hasFlags = statusInfo && (typeof statusInfo.channel1 === 'boolean' || typeof statusInfo.channel2 === 'boolean')
  const ch1Tag = hasFlags ? (statusInfo.channel1 ? ' (✔)' : ' (✖)') : ''
  const ch2Tag = hasFlags ? (statusInfo.channel2 ? ' (✔)' : ' (✖)') : ''
  return `⚠️ *Verification incomplete*

You followed only one channel. Both official channels are required:

╭─「 *Required channels* 」
│
│ ① *${ch1.name}*${ch1Tag}
│ ${ch1.url}
│
│ ② *${ch2.name}*${ch2Tag}
│ ${ch2.url}
│
╰────────────────

After following both, type \`.verif\`.`
}

const CHECK_FAILED_MESSAGE = `⚠️ *Could not check channel membership*

The WhatsApp newsletter API did not respond. This does not count as verified — please try again shortly with:
• \`.verif retry\`
• \`.verif refresh\``

const BLOCKED_MESSAGE = buildBlockedMessage()
const PARTIAL_MESSAGE = buildPartialMessage()

const WHITELIST_COMMANDS = new Set(['verif', 'verify', 'cekverif', 'checkverif', 'unverif', 'unverify'])

const memoryCache = new Map()

function ensureDbDir() {
  if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true })
}

function cleanSender(sender) {
  if (!sender) return ''
  const num = normalizeNumber(sender)
  if (num) return num
  return String(sender).split('@')[0].split(':')[0].replace(/[^0-9]/g, '')
}

function resolveSenderIds(sender, conn = null, m = null) {
  const ids = []
  const addId = (raw) => {
    if (!raw) return
    const str = String(raw).trim()
    if (!str || str.endsWith('@g.us') || str.endsWith('@newsletter') || str === 'status@broadcast') return
    const cleaned = cleanSender(str)
    if (cleaned && !ids.includes(cleaned)) ids.push(cleaned)
    if (str.endsWith('@lid') && conn?.store?.contacts?.[str]) {
      const contact = conn.store.contacts[str]
      const mapped = cleanSender(contact.id || contact.phoneNumber || contact.jid)
      if (mapped && !ids.includes(mapped)) ids.unshift(mapped)
    }
  }

  const rawCandidates = [
    m?.key?.participantAlt,
    m?.key?.remoteJidAlt,
    sender,
    m?.sender,
    m?.key?.participant,
    m?.participant,
    !m?.isGroup && m?.key?.remoteJid ? m.key.remoteJid : null,
  ].filter(Boolean)

  const phoneFirst = rawCandidates.filter((c) => !String(c).endsWith('@lid'))
  const lidCandidates = rawCandidates.filter((c) => String(c).endsWith('@lid'))
  for (const c of [...phoneFirst, ...lidCandidates]) addId(c)
  return ids
}

function loadDatabase() {
  try {
    ensureDbDir()
    if (!fs.existsSync(DB_PATH)) {
      fs.writeFileSync(DB_PATH, '{}', 'utf8')
      return
    }
    const data = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'))
    const owners = getConfiguredOwners()
    for (const [key, val] of Object.entries(data)) {
      if (owners.has(key) && val?.status === STATUS.NOT_FOLLOWED) continue
      memoryCache.set(key, val)
    }
  } catch (e) {
    console.error('[CHANNEL_SECURITY] Failed to load database:', e.message)
  }
}

function saveDatabase() {
  try {
    ensureDbDir()
    const owners = getConfiguredOwners()
    const obj = {}
    for (const [key, val] of memoryCache.entries()) {
      if (owners.has(key)) continue
      obj[key] = val
    }
    fs.writeFileSync(DB_PATH, JSON.stringify(obj, null, 2), 'utf8')
  } catch (e) {
    console.error('[CHANNEL_SECURITY] Failed to save database:', e.message)
  }
}

loadDatabase()

function evaluateRecord(record) {
  if (!record) return { status: STATUS.NOT_FOLLOWED, expired: false, channel1: false, channel2: false, record: null }
  const now = Date.now()
  if (record.expiresAt && now > record.expiresAt) {
    return { status: STATUS.NOT_FOLLOWED, expired: true, channel1: Boolean(record.channel1), channel2: Boolean(record.channel2), record }
  }
  if (record.status === STATUS.CHECK_FAILED) {
    return {
      status: STATUS.CHECK_FAILED,
      expired: false,
      channel1: Boolean(record.channel1),
      channel2: Boolean(record.channel2),
      record,
      error: record.error || 'WhatsApp Newsletter API connection issue',
    }
  }
  const ch1 = Boolean(record.channel1)
  const ch2 = Boolean(record.channel2)
  if (record.status === STATUS.PARTIALLY_FOLLOWED) {
    return { status: STATUS.PARTIALLY_FOLLOWED, expired: false, record, channel1: ch1, channel2: ch2 }
  }
  if (record.status === STATUS.FOLLOWED) {
    if (ch1 && ch2) return { status: STATUS.FOLLOWED, expired: false, record, channel1: true, channel2: true }
    if (ch1 || ch2) return { status: STATUS.PARTIALLY_FOLLOWED, expired: false, record, channel1: ch1, channel2: ch2 }
    return { status: STATUS.NOT_FOLLOWED, expired: false, channel1: false, channel2: false, record }
  }
  return { status: record.status || STATUS.NOT_FOLLOWED, expired: false, channel1: ch1, channel2: ch2, record }
}

function getUserStatus(sender, conn = null, m = null) {
  if (isCreator(sender, conn, m) || isOwner(sender, conn, m)) {
    return {
      status: STATUS.FOLLOWED,
      expired: false,
      channel1: true,
      channel2: true,
      isBypass: true,
      record: { sender: cleanSender(sender), status: STATUS.FOLLOWED, channel1: true, channel2: true },
    }
  }
  const candidateIds = resolveSenderIds(sender, conn, m)
  if (!candidateIds.length) return { status: STATUS.NOT_FOLLOWED, expired: false, channel1: false, channel2: false, record: null }

  let fallbackResult = null
  for (const id of candidateIds) {
    const record = memoryCache.get(id)
    if (!record) continue
    const evaluated = evaluateRecord(record)
    if (evaluated.status === STATUS.FOLLOWED && !evaluated.expired) {
      for (const aliasId of candidateIds) if (!memoryCache.has(aliasId)) memoryCache.set(aliasId, record)
      return evaluated
    }
    if (!fallbackResult) fallbackResult = evaluated
  }
  return fallbackResult || { status: STATUS.NOT_FOLLOWED, expired: false, channel1: false, channel2: false, record: null }
}

function verifyUser(sender, verifiedBy = 'user_claim', customTtlDays = null, channelsStatus = { channel1: true, channel2: true }, conn = null, m = null) {
  const candidateIds = resolveSenderIds(sender, conn, m)
  const primaryId = candidateIds[0] || cleanSender(sender)
  if (!primaryId) return null
  const days = customTtlDays || CACHE_TTL_DAYS
  const ttlMs = days * 24 * 60 * 60 * 1000
  const now = Date.now()
  const ch1 = Boolean(channelsStatus?.channel1)
  const ch2 = Boolean(channelsStatus?.channel2)
  const isBoth = ch1 && ch2
  const isPartial = !isBoth && (ch1 || ch2)
  const record = {
    sender: primaryId,
    status: isBoth ? STATUS.FOLLOWED : isPartial ? STATUS.PARTIALLY_FOLLOWED : STATUS.NOT_FOLLOWED,
    verifiedAt: now,
    expiresAt: isBoth ? now + ttlMs : 0,
    ttlDays: days,
    channel1: ch1,
    channel2: ch2,
    verifiedBy,
  }
  for (const id of candidateIds.length ? candidateIds : [primaryId]) memoryCache.set(id, { ...record, sender: id })
  saveDatabase()
  return record
}

function recordCheckFailed(sender, errorMessage = 'API error', conn = null, m = null) {
  const candidateIds = resolveSenderIds(sender, conn, m)
  const primaryId = candidateIds[0] || cleanSender(sender)
  if (!primaryId) return null
  const current = getUserStatus(sender, conn, m)
  if (current.status === STATUS.FOLLOWED && !current.expired) return current.record
  const record = {
    sender: primaryId,
    status: STATUS.CHECK_FAILED,
    checkedAt: Date.now(),
    error: errorMessage,
    channel1: Boolean(current.channel1),
    channel2: Boolean(current.channel2),
    expiresAt: 0,
  }
  for (const id of candidateIds.length ? candidateIds : [primaryId]) memoryCache.set(id, { ...record, sender: id })
  return record
}

function clearUserCache(sender, conn = null, m = null) {
  const candidateIds = resolveSenderIds(sender, conn, m)
  const ids = candidateIds.length ? candidateIds : [cleanSender(sender)].filter(Boolean)
  for (const id of ids) memoryCache.delete(id)
  if (ids.length) saveDatabase()
}

function revokeUser(sender, reason = 'unfollowed', conn = null, m = null) {
  const candidateIds = resolveSenderIds(sender, conn, m)
  const ids = candidateIds.length ? candidateIds : [cleanSender(sender)].filter(Boolean)
  if (!ids.length) return false
  const now = Date.now()
  for (const id of ids) {
    const record = memoryCache.get(id) || { sender: id }
    record.status = STATUS.NOT_FOLLOWED
    record.revokedAt = now
    record.revokeReason = reason
    record.expiresAt = 0
    record.channel1 = false
    record.channel2 = false
    memoryCache.set(id, record)
  }
  saveDatabase()
  return true
}

async function checkSingleChannelLive(sock, channel) {
  const inviteCode = channel.code
  if (!sock || typeof sock.newsletterMetadata !== 'function') {
    const errMsg = 'Baileys sock.newsletterMetadata is not available on the active socket'
    logChannelDiagnostic('error', `Failed to fetch metadata for ${channel.id} (${channel.name}): ${errMsg}`)
    return { success: false, channelId: channel.id, channel: channel.name, url: channel.url, code: inviteCode, id: channel.jid, source: 'unavailable', error: errMsg }
  }

  let inviteError = null
  let jidError = null

  if (inviteCode) {
    try {
      const meta = await sock.newsletterMetadata('invite', inviteCode)
      if (meta && (meta.id || meta.name)) {
        const state = meta.state ? String(meta.state).toUpperCase() : 'ACTIVE'
        if (state && state !== 'ACTIVE') {
          return { success: false, channelId: channel.id, channel: channel.name, url: channel.url, code: inviteCode, id: meta.id || channel.jid, name: meta.name || channel.name, state, source: 'invite', error: `Channel is not active (${state})` }
        }
        return { success: true, channelId: channel.id, channel: channel.name, url: channel.url, code: inviteCode, id: meta.id || channel.jid, name: meta.name || channel.name, invite: meta.invite || inviteCode, state, subscribers: meta.subscribers, viewerRole: meta.viewer_metadata?.role || null, source: 'invite', verified: true }
      }
      inviteError = new Error('newsletterMetadata("invite") returned an empty response')
    } catch (err) {
      inviteError = err
    }
  }

  if (channel.jid) {
    try {
      const meta = await sock.newsletterMetadata('jid', channel.jid)
      if (meta && (meta.id || meta.name)) {
        const state = meta.state ? String(meta.state).toUpperCase() : 'ACTIVE'
        if (state && state !== 'ACTIVE') {
          return { success: false, channelId: channel.id, channel: channel.name, url: channel.url, code: inviteCode, id: meta.id || channel.jid, name: meta.name || channel.name, state, source: 'jid', error: `Channel is not active (${state})` }
        }
        return { success: true, channelId: channel.id, channel: channel.name, url: channel.url, code: inviteCode, id: meta.id || channel.jid, name: meta.name || channel.name, invite: meta.invite || inviteCode, state, subscribers: meta.subscribers, viewerRole: meta.viewer_metadata?.role || null, source: 'jid', verified: true }
      }
      jidError = new Error('newsletterMetadata("jid") returned an empty response')
    } catch (err) {
      jidError = err
    }
  }

  const finalError = jidError || inviteError
  return { success: false, channelId: channel.id, channel: channel.name, url: channel.url, code: inviteCode, id: channel.jid, source: 'error', error: finalError ? finalError.message || String(finalError) : 'Invalid API response / timeout' }
}

async function validateChannelsLive(sock) {
  if (OFFICIAL_CHANNELS.length < 2) return { success: false, status: STATUS.CHECK_FAILED, error: 'Two channels must be configured' }
  const [ch1Def, ch2Def] = OFFICIAL_CHANNELS
  const [res1, res2] = await Promise.all([checkSingleChannelLive(sock, ch1Def), checkSingleChannelLive(sock, ch2Def)])
  const allOk = Boolean(res1.success && res2.success)
  let errorMessage = null
  if (!allOk) {
    const errs = []
    if (!res1.success) errs.push(`Channel 1 (${res1.channel}): ${res1.error || 'could not fetch metadata'}`)
    if (!res2.success) errs.push(`Channel 2 (${res2.channel}): ${res2.error || 'could not fetch metadata'}`)
    errorMessage = errs.join('; ')
  }
  return { success: allOk, status: allOk ? STATUS.FOLLOWED : STATUS.CHECK_FAILED, channel1: res1, channel2: res2, channels: [res1, res2], error: errorMessage }
}

/** Optional access gate. Returns true immediately when channel security is disabled. */
async function checkChannelSecurity(m, conn, command, options = {}) {
  try {
    if (!isChannelSecurityActive()) return true
    const cmd = String(command || '').toLowerCase().trim()
    if (!cmd || WHITELIST_COMMANDS.has(cmd)) return true
    if (options.isOwner || m?.isCreator || m?.isOwner || isCreator(m?.sender, conn, m) || isOwner(m?.sender, conn, m)) return true
    if (m?.isGroup && (options.isAdmin || m?.isAdmin) && ALLOW_GROUP_ADMINS) return true

    const userStatus = getUserStatus(m?.sender, conn, m)
    if (userStatus.status === STATUS.FOLLOWED && !userStatus.expired) return true

    if (userStatus.status === STATUS.CHECK_FAILED) {
      await conn.sendMessage(m.chat, { text: `${CHECK_FAILED_MESSAGE}\n\n_Details: ${userStatus.error || 'Invalid API response'}_` }, { quoted: m }).catch(() => {})
      return false
    }
    if (userStatus.status === STATUS.PARTIALLY_FOLLOWED) {
      await conn.sendMessage(m.chat, { text: buildPartialMessage(userStatus) }, { quoted: m }).catch(() => {})
      return false
    }
    await conn.sendMessage(m.chat, { text: buildBlockedMessage() }, { quoted: m }).catch(() => {})
    return false
  } catch (err) {
    logChannelDiagnostic('error', 'Exception inside checkChannelSecurity', { error: err?.message })
    return false
  }
}

async function onBotConnected(sock) {
  if (!sock || !isChannelSecurityActive()) return
  try {
    const check = await validateChannelsLive(sock)
    if (check.success) {
      logChannelDiagnostic('info', 'Channel security is active — both configured channels validated', { channel1: OFFICIAL_CHANNELS[0].name, channel2: OFFICIAL_CHANNELS[1].name })
    } else {
      logChannelDiagnostic('warn', 'Channel security is active (initial channel validation pending)', { error: check.error })
    }
  } catch (err) {
    logChannelDiagnostic('warn', 'Initial channel validation on connect failed', { error: err?.message })
  }
}

async function handleCommand({ conn, m, command, args = [], prefix = '.', isOwnerUser = false }) {
  const cmd = String(command || '').toLowerCase()
  const subCmd = String(args[0] || '').toLowerCase()
  const ownerFlag = isOwnerUser || isCreator(m.sender, conn, m) || isOwner(m.sender, conn, m)

  if (!isChannelSecurityActive()) {
    const text = cmd === 'checkverif' || cmd === 'cekverif'
      ? 'ℹ️ Channel verification is not enabled on this bot. All commands are available without following any channel.'
      : 'ℹ️ Channel verification is disabled by the bot owner. You do not need to verify.'
    return conn.sendMessage(m.chat, { text }, { quoted: m })
  }

  const [ch1, ch2] = OFFICIAL_CHANNELS

  if (cmd === 'cekverif' || cmd === 'checkverif') {
    if (ownerFlag) {
      return conn.sendMessage(m.chat, { text: `👑 *Status: Owner / Creator*\n\nYou have full access to every ${global.botname || 'IBUKUN MD'} feature without restrictions.` }, { quoted: m })
    }
    const userStatus = getUserStatus(m.sender, conn, m)
    if (userStatus.status === STATUS.FOLLOWED && !userStatus.expired) {
      const timeLeftMs = userStatus.record?.expiresAt ? userStatus.record.expiresAt - Date.now() : 0
      const daysLeft = Math.ceil(timeLeftMs / (1000 * 60 * 60 * 24))
      return conn.sendMessage(m.chat, {
        text: `✅ *Status: Verified*\n\n╭─「 *Channel status* 」\n│ ✔ ① ${ch1.name}: *verified*\n│ ✔ ② ${ch2.name}: *verified*\n╰────────────────\n\n⏳ *Valid for:* ${daysLeft > 0 ? `${daysLeft} day(s)` : 'Active'}\n📌 *Refresh:* \`${prefix}verif refresh\``,
      }, { quoted: m })
    }
    if (userStatus.status === STATUS.CHECK_FAILED) {
      return conn.sendMessage(m.chat, { text: `${CHECK_FAILED_MESSAGE}\n\n_Details: ${userStatus.error || 'Server timeout'}_` }, { quoted: m })
    }
    if (userStatus.status === STATUS.PARTIALLY_FOLLOWED) {
      return conn.sendMessage(m.chat, { text: buildPartialMessage(userStatus) }, { quoted: m })
    }
    return conn.sendMessage(m.chat, { text: buildBlockedMessage() }, { quoted: m })
  }

  if (cmd === 'unverif' || cmd === 'unverify') {
    if (!ownerFlag) return conn.sendMessage(m.chat, { text: global.mess?.only?.owner || 'This command is reserved for the bot owner.' }, { quoted: m })
    const mentioned = m.mentionedJid?.[0]
    const target = m.quoted?.sender || mentioned || (args[0] ? `${normalizeNumber(args[0])}@s.whatsapp.net` : null)
    if (!target || target === '@s.whatsapp.net') {
      return conn.sendMessage(m.chat, { text: `Usage: \`${prefix}unverif @user\` or reply to a user's message.` }, { quoted: m })
    }
    revokeUser(target, 'manual_owner_unverif', conn, m.quoted || null)
    const targetClean = normalizeNumber(target) || target.split('@')[0]
    return conn.sendMessage(m.chat, { text: `🔒 *Access revoked*\n\nVerification for @${targetClean} was removed. They must run \`${prefix}verif\` again.`, mentions: [target] }, { quoted: m })
  }

  const isRetryOrRefresh = ['refresh', 'retry', "repeat"].includes(subCmd)
  const curStatus = getUserStatus(m.sender, conn, m)
  const wasAlreadyFollowed = curStatus.status === STATUS.FOLLOWED && !curStatus.expired
  if (!isRetryOrRefresh && wasAlreadyFollowed) {
    return conn.sendMessage(m.chat, { text: `✅ *Already verified*\n\nYou are verified for both official channels and have full access to ${global.botname || 'IBUKUN MD'}. Type \`${prefix}menu\` to begin.\n_Refresh status: \`${prefix}verif refresh\`._` }, { quoted: m })
  }

  const check = await validateChannelsLive(conn)
  if (!check.success || check.status === STATUS.CHECK_FAILED) {
    if (!wasAlreadyFollowed) recordCheckFailed(m.sender, check.error || 'Server timeout', conn, m)
    return conn.sendMessage(m.chat, { text: `${CHECK_FAILED_MESSAGE}\n\n_Details: ${check.error || 'Timeout / invalid API response'}_` }, { quoted: m })
  }

  if (isRetryOrRefresh && !wasAlreadyFollowed) clearUserCache(m.sender, conn, m)
  verifyUser(m.sender, isRetryOrRefresh ? 'user_refresh' : 'user_claim', null, { channel1: Boolean(check.channel1?.success), channel2: Boolean(check.channel2?.success) }, conn, m)

  const title = isRetryOrRefresh ? '🎉 *Verification refreshed!*' : '🎉 *Verification successful!*'
  return conn.sendMessage(m.chat, {
    text: `${title}\n\nBoth official channels are verified:\n✔ Channel 1: ${ch1.name} (connected)\n✔ Channel 2: ${ch2.name} (connected)\n\nWelcome to *${global.botname || 'IBUKUN MD'}*! All features are now unlocked. Type \`${prefix}menu\` to start.`,
  }, { quoted: m })
}

module.exports = {
  PERMANENT_ENABLED: false,
  STATUS,
  OFFICIAL_CHANNELS,
  DEFAULT_CHANNELS: OFFICIAL_CHANNELS,
  BLOCKED_MESSAGE,
  PARTIAL_MESSAGE,
  CHECK_FAILED_MESSAGE,
  WHITELIST_COMMANDS,
  isChannelSecurityActive,
  extractChannelCode,
  getMandatoryChannels,
  buildBlockedMessage,
  buildPartialMessage,
  cleanSender,
  resolveSenderIds,
  getUserStatus,
  verifyUser,
  recordCheckFailed,
  clearUserCache,
  revokeUser,
  checkSingleChannelLive,
  validateChannelsLive,
  checkChannelSecurity,
  onBotConnected,
  handleCommand,
  memoryCache,
}
