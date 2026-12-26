/**
 * IBUKUN MD — Global configuration
 * ------------------------------------------------------------------
 * Values are resolved in this order:
 *   1. database/runtime_config.json (edited live from the dashboard)
 *   2. environment variables / .env (secrets and deployment settings)
 *   3. safe built-in defaults
 *
 * Never hard-code private API keys or phone numbers in this file.
 */
'use strict'

const fs = require('fs')
const path = require('path')
const chalk = require('./lib/chalk-safe')
require('./lib/env').loadEnv()

const ROOT = __dirname
const env = process.env

function readJson(file, fallback) {
  try {
    if (!fs.existsSync(file)) return fallback
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

const runtime = readJson(path.join(ROOT, 'database', 'runtime_config.json'), {}) || {}
global.runtimeConfig = runtime

const runtimeValue = (key) => {
  const v = runtime[key]
  return v !== undefined && v !== null && v !== '' ? v : undefined
}

function boolValue(raw, fallback) {
  if (raw === undefined || raw === null || raw === '') return fallback
  if (typeof raw === 'boolean') return raw
  return ['1', 'true', 'yes', 'on', 'enabled'].includes(String(raw).trim().toLowerCase())
}

function listValue(raw) {
  if (raw === undefined || raw === null) return []
  if (Array.isArray(raw)) return raw.flatMap(listValue)
  return String(raw)
    .split(/[,\s]+/)
    .map((v) => v.trim())
    .filter(Boolean)
}

function normalizeNumber(input) {
  if (!input) return ''
  let value = String(input).trim()
  if (value.includes('@')) value = value.split('@')[0]
  if (value.includes(':')) value = value.split(':')[0]
  value = value.replace(/[^0-9]/g, '')
  if (value.startsWith('0') && env.DEFAULT_COUNTRY_CODE) {
    value = String(env.DEFAULT_COUNTRY_CODE).replace(/\D/g, '') + value.slice(1)
  }
  return value
}

// ── Runtime behavior toggles ────────────────────────────────────────────────
global.autoTyping = boolValue(runtimeValue('autoTyping'), boolValue(env.AUTO_TYPING, false))
global.autoRecord = boolValue(runtimeValue('autoRecord'), boolValue(env.AUTO_RECORD, false))
global.autoblockmorroco = boolValue(env.AUTO_BLOCK_212, false)
global.wlcm = boolValue(env.WELCOME_ENABLED, false)
global.autokickmorroco = boolValue(env.AUTO_KICK_212, false)
global.antispam = boolValue(env.ANTI_SPAM, false)
global.autoreactsw = boolValue(runtimeValue('autoReactStatus'), boolValue(env.AUTO_REACT_STATUS, false))
global.botMute = boolValue(env.BOT_MUTE, false)

// ── Brand & identity ─────────────────────────────────────────────────────────
global.botname = String(runtimeValue('botName') || env.BOT_NAME || 'IBUKUN MD')
global.version = String(env.BOT_VERSION || '2.0.0')
global.prefix = String(runtimeValue('prefix') || env.PREFIX || '.').slice(0, 3) || '.'
global.ownername = String(runtimeValue('ownerName') || env.OWNER_NAME || 'Ibukun')
global.timezone = String(runtimeValue('timezone') || env.TIMEZONE || 'Africa/Lagos')
global.wm = global.botname
global.packname = String(runtimeValue('stickerPack') || env.STICKER_PACK || global.botname)
global.author = String(runtimeValue('stickerAuthor') || env.STICKER_AUTHOR || 'Crafted by Ibukun')
global.botscript = String(runtimeValue('scriptUrl') || env.BOT_SCRIPT_URL || '')

const ownerNumbers = [
  ...new Set(
    [
      ...listValue(env.OWNER_NUMBER),
      ...listValue(env.OWNER_NUMBERS),
      ...listValue(runtimeValue('ownerNumber')),
    ]
      .map(normalizeNumber)
      .filter(Boolean)
  ),
]

global.owner = ownerNumbers
global.ownernumber = ownerNumbers[0] || ''
global.ownernomer = ownerNumbers[0] || ''
global.ownerNumber = ownerNumbers.map((n) => `${n}@s.whatsapp.net`)
global.creator = ownerNumbers[0] ? `${ownerNumbers[0]}@s.whatsapp.net` : ''
global.botnumber = normalizeNumber(runtimeValue('botNumber') || env.BOT_NUMBER || '')

// ── Links & socials (kept blank unless explicitly configured) ───────────────
global.ownerweb = String(runtimeValue('website') || env.WEBSITE_URL || '')
global.websitex = String(runtimeValue('website') || env.WEBSITE_URL || '')
global.wagc = String(runtimeValue('supportGroup') || env.SUPPORT_GROUP || '')
global.saluran = String(runtimeValue('whatsappChannel') || env.WHATSAPP_CHANNEL || '')
global.ig = String(env.INSTAGRAM_HANDLE || '')
global.tele = String(env.TELEGRAM_HANDLE || '')
global.ttowner = String(env.TIKTOK_HANDLE || '')
global.socialm = String(env.GITHUB_HANDLE || '')
global.location = String(env.OWNER_LOCATION || '')

// ── Channel notification / security ─────────────────────────────────────────
global.channel = String(runtimeValue('channelJid') || env.CHANNEL_JID || '')
global.channeln = String(runtimeValue('channelName') || env.CHANNEL_NAME || `${global.botname} Updates`)
global.gc = String(runtimeValue('supportGroup') || env.SUPPORT_GROUP || '')

// ── Media shown in menus and welcome cards ─────────────────────────────────
global.thumbnail = String(runtimeValue('thumbnail') || env.MENU_THUMBNAIL || '')
global.thumbnailvid = String(runtimeValue('thumbnailvid') || env.MENU_VIDEO || '')
global.videothumb = global.thumbnailvid
global.welcomeBg = String(runtimeValue('welcomeBg') || env.WELCOME_BG || '')
global.goodbyeBg = String(runtimeValue('goodbyeBg') || env.GOODBYE_BG || '')
global.qris = String(env.QRIS_IMAGE || '')
global.music = String(runtimeValue('music') || env.MENU_MUSIC || '')

// ── Payments (optional) ──────────────────────────────────────────────────────
global.nodana = String(env.PAYMENT_DANA || '')
global.nogopay = String(env.PAYMENT_GOPAY || '')
global.noovo = String(env.PAYMENT_OVO || '')
global.andana = String(env.PAYMENT_DANA_NAME || '')
global.angopay = String(env.PAYMENT_GOPAY_NAME || '')
global.anovo = String(env.PAYMENT_OVO_NAME || '')

// ── Integrations & API keys (environment only) ──────────────────────────────
global.aiso = listValue(env.GEMINI_API_KEYS || env.GEMINI_API_KEY || '')
global.keyopenai = String(env.OPENAI_API_KEY || '')
global.telegramToken = String(env.TELEGRAM_BOT_TOKEN || '')
global.spotify_client_id = String(env.SPOTIFY_CLIENT_ID || '')
global.spotify_client_secret = String(env.SPOTIFY_CLIENT_SECRET || '')
global.spotify_backup_token = String(env.SPOTIFY_BACKUP_TOKEN || '')
global.yonzApiKey = String(env.YONZ_API_KEY || '')
global.veniceApiKey = String(env.VENICE_API_KEY || '')
global.virtuSimApiKey = String(env.VIRTUSIM_API_KEY || '')
global.domainotp = String(env.OTP_API_URL || '')
global.apikeyotp = String(env.OTP_API_KEY || '')
global.stabilityApiKey = String(env.STABILITY_API_KEY || '')
global.firebaseApiKey = String(env.FIREBASE_API_KEY || '')
global.termaiKey = String(env.TERMAI_API_KEY || '')
global.api = global.api || {}
global.api.reactch = listValue(env.REACTCH_API_KEYS || '')
global.fiturBaruApiKeys = {
  nexadev: String(env.NEXADEV_API_KEY || ''),
  spotifyOembed: String(env.SPOTIFY_OEMBED_URL || ''),
}

// Cloudflare DNS profiles (single-line JSON in .env: command -> { zone, token, tld })
global.cfDnsProfiles = (() => {
  try {
    const parsed = JSON.parse(env.CLOUDFLARE_DNS_PROFILES || '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
})()

// Pterodactyl / panel provisioning (optional)
global.domain = String(env.PANEL_DOMAIN || '')
global.apikey = String(env.PANEL_API_KEY || '')
global.capikey = String(env.PANEL_CLIENT_API_KEY || '')
global.domain2 = String(env.PANEL2_DOMAIN || '')
global.apikey2 = String(env.PANEL2_API_KEY || '')
global.capikey2 = String(env.PANEL2_CLIENT_API_KEY || '')
global.docker2 = String(env.PANEL2_DOCKER_IMAGE || '')
global.eggsnya = String(env.PANEL_EGG_ID || '15')
global.eggsnya2 = String(env.PANEL2_EGG_ID || '15')
global.nodes = String(env.PANEL_NODE_ID || '1')
global.location2 = String(env.PANEL_LOCATION_ID || '1')
global.location3 = String(env.PANEL_NODE_LOCATION_ID || '1')
global.apiDigitalOcean = String(env.DIGITALOCEAN_TOKEN || '')

// ── Chat / automation switches ───────────────────────────────────────────────
global.publicMode = boolValue(runtimeValue('publicMode'), boolValue(env.PUBLIC_MODE, true))
global.autoRead = boolValue(runtimeValue('autoRead'), boolValue(env.AUTO_READ, false))
global.autoBlockCalls = boolValue(runtimeValue('autoBlockCalls'), boolValue(env.AUTO_BLOCK_CALLS, false))
global.channelSecurityEnabled = boolValue(runtimeValue('channelSecurity'), boolValue(env.CHANNEL_SECURITY_ENABLED, false))
global.settings = {
  autoreact: boolValue(runtimeValue('autoReact'), boolValue(env.AUTO_REACT, true)),
}

// Random status reaction emojis
global.emoji = ['🔥', '⚡', '💫', '✨', '🌙', '🪐', '💎', '🎯', '🚀', '🌟', '🎧', '📌', '🧿', '🪽']

// ── User-facing response strings ─────────────────────────────────────────────
global.mess = {
  wait: `⏳ *[ ${global.botname} ]* Please wait a moment...`,
  success: `✅ *[ ${global.botname} ]* Success!`,
  on: `✅ *[ ${global.botname} ]* Enabled.`,
  off: `🛑 *[ ${global.botname} ]* Disabled.`,
  done: `✅ *[ ${global.botname} ]* Done.`,
  owner: '👑 This command is reserved for the bot owner.',
  premium: '💎 This feature is for premium members only. Type *.premium* to unlock it.',
  query: {
    text: '✍️ Please provide the required text.',
    link: '🔗 Please provide a valid link.',
  },
  error: {
    fitur: '⚠️ Something went wrong while processing that feature. Please try again.',
  },
  only: {
    group: '👥 This command can only be used in groups.',
    private: '💬 This command can only be used in private chats.',
    owner: '👑 This command is reserved for the bot owner.',
    admin: '🛡️ This command is for group admins only.',
    badmin: '🛡️ I need to be a group admin before I can run that command.',
    premium: '💎 This feature is for premium members only.',
  },
}

global.msg = { wait: global.mess.wait, eror: global.mess.error.fitur }

// Clean ASCII/Unicode menu borders
global.decor = {
  menut: '╭──────────────────',
  menub: '╰──────────────────',
  menub2: '│',
  menuf: '├──────────────────',
  hiasan: '✦',
  menuh: '│',
  menua: '•',
  menus: '│',
  htki: '「',
  htka: '」',
  haki: '✦',
  haka: '✦',
  lopr: '•',
  lolm: '•',
  htjava: '◆',
}

// ── RPG emoji map ────────────────────────────────────────────────────────────
global.rpg = {
  emoticon(string) {
    string = String(string || '').toLowerCase()
    const emot = {
      level: '🏅', limit: '📊', health: '❤️', exp: '✨', atm: '🏧', money: '💵', bank: '🏦',
      potion: '🧪', diamond: '💎', common: '⚪', uncommon: '🟢', mythic: '🔮', legendary: '👑',
      superior: '🌟', pet: '🐾', trash: '🗑️', armor: '🛡️', sword: '⚔️', pickaxe: '⛏️',
      fishingrod: '🎣', wood: '🪵', rock: '🪨', string: '🧵', horse: '🐴', cat: '🐱',
      dog: '🐶', fox: '🦊', robo: '🤖', petfood: '🥫', iron: '⛓️', gold: '🪙',
      emerald: '💚', upgrader: '📈', chip: '🎫', umpan: '🪱', naga: '🐉', phonix: '🔥',
      kyubi: '🦊', griffin: '🦅', centaur: '🏹', skata: '🌀',
    }
    const match = Object.keys(emot).find((v) => new RegExp(v, 'i').test(string))
    return match ? emot[match] : ''
  },
}

// ── Session & helpers ────────────────────────────────────────────────────────
global.sessionName = String(env.SESSION_NAME || 'sessions')
global.hituet = 0

const thumbPath = path.resolve(ROOT, 'data/image/thumb.jpg')
global.thum = fs.existsSync(thumbPath) ? fs.readFileSync(thumbPath) : Buffer.alloc(0)
global.log0 = global.thum
global.err4r = global.thum
global.thumb = global.thum
global.defaultpp = ''

// Menu image makers
global.flaming = 'https://www6.flamingtext.com/net-fu/proxy_form.cgi?&imageoutput=true&script=sketch-name&doScale=true&scaleWidth=800&scaleHeight=500&fontsize=100&text='
global.fluming = 'https://www6.flamingtext.com/net-fu/proxy_form.cgi?&imageoutput=true&script=fluffy-logo&doScale=true&scaleWidth=800&scaleHeight=500&fontsize=100&text='
global.flarun = 'https://www6.flamingtext.com/net-fu/proxy_form.cgi?&imageoutput=true&script=runner-logo&doScale=true&scaleWidth=800&scaleHeight=500&fontsize=100&text='
global.flasmurf = 'https://www6.flamingtext.com/net-fu/proxy_form.cgi?&imageoutput=true&script=smurfs-logo&doScale=true&scaleWidth=800&scaleHeight=500&fontsize=100&text='

// Document MIME helpers
global.doc1 = 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
global.doc2 = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
global.doc3 = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
global.doc4 = 'application/zip'
global.doc5 = 'application/pdf'
global.doc6 = 'application/vnd.android.package-archive'

// ── Runtime overrides written by WhatsApp commands (music / menu art) ───────
;(function applyRuntimeOverrides() {
  try {
    if (runtime.music) global.music = runtime.music
    if (runtime.thumbnail) global.thumbnail = runtime.thumbnail
    if (runtime.thumbnailvid) {
      global.thumbnailvid = runtime.thumbnailvid
      global.videothumb = runtime.thumbnailvid
    }
    if (runtime.spotify_backup_token) global.spotify_backup_token = runtime.spotify_backup_token
  } catch {}
})()

if (env.IBUKUN_DEBUG_CONFIG === '1') {
  console.log(chalk.cyan(`[CONFIG] ${global.botname} v${global.version} • prefix "${global.prefix}" • owner ${global.ownernumber || 'not set'}`))
}

module.exports = {
  runtime,
  normalizeNumber,
  readJson,
}
