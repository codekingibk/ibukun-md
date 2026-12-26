require('./settings')
const { modul } = require('./module');
const moment = require('moment-timezone');
const { chat: geminiChat } = require('./scrape/gemmy');
const { baileys, boom, chalk, fs, figlet, FileType, path, pino, process, PhoneNumber, axios, yargs, _ } = modul;
const { Boom } = boom
const {
	default: makeWASocket,
	BufferJSON,
	DisconnectReason,
	makeInMemoryStore,
	useMultiFileAuthState,
	delay,
	generateForwardMessageContent,
    prepareWAMessageMedia,
    generateWAMessageFromContent,
    generateWAMessage,
    generateMessageID,
    downloadContentFromMessage,
    jidDecode,
    makeCacheableSignalKeyStore,
    getAggregateVotesInPollMessage,
    Browsers,
    proto
} = require("cantarelllaa")
const crypto = require('crypto')
const cfonts = require('cfonts');
const { color, bgcolor } = require('./lib/color')
const { TelegraPh } = require('./lib/uploader')
const NodeCache = require("node-cache")
const { exec } = require('child_process');
const canvafy = require("canvafy")
const {
     loadModule
     } = require('./lib/functions');
const { 
  addSewaGroup, 
  checkSewaGroup, 
  getSewaPosition, 
  msToDate, 
  expiredCheck, 
  remindSewa, 
  getGcName 
} = require('./lib/sewa')
global.sewa = JSON.parse(fs.readFileSync('./database/sewa.json'))
let autoCloseDB = JSON.parse(fs.readFileSync('./database/autoco.json'));
function saveAutoClose() {
    fs.writeFileSync('./database/autoco.json', JSON.stringify(autoCloseDB, null, 2))}
const { parsePhoneNumber } = require("libphonenumber-js")
let _welcome = JSON.parse(fs.readFileSync('./database/welcome.json'))
let _left = JSON.parse(fs.readFileSync('./database/left.json'))
const Pino = require("pino")
const { randomBytes } = require('crypto')
const readline = require("readline")
const colors = require('colors')
const { start } = require('./lib/spinner')
const { uncache, nocache } = require('./lib/loader')
const { imageToWebp, videoToWebp, writeExifImg, writeExifVid } = require('./lib/exif')
const { toAudio, toPTT } = require('./lib/converter')
const richfix = require('./lib/richfix')
const channelSecurity = require('./lib/channel_security')
const { smsg, isUrl, generateMessageTag, getBuffer, getSizeMedia, fetchJson, await, sleep, reSize } = require('./lib/myfunc')

const http = require('http')
const processStartedAt = Date.now()
const prefix = global.prefix || '.'
const rawPairingPhone = process.env.PAIRING_NUMBER || global.pairingNumber || ''
let phoneNumber = rawPairingPhone ? String(rawPairingPhone).replace(/\D/g, '') : ''
global.db = JSON.parse(fs.readFileSync('./database/database.json'))
if (global.db) global.db = {
sticker: {},
database: {}, 
groups: {}, 
game: {},
others: {},
users: {},
chats: {},
settings: {},
data: {},
...(global.db || {})
}
const pairingCode = Boolean(phoneNumber) || process.argv.includes("--pairing-code")
const useQrPairing = process.env.IBUKUN_PAIR_MODE === 'qr' || process.argv.includes('--qr')
const webEventsEnabled = process.env.IBUKUN_WEB_EVENT === '1' || process.argv.includes('--web-events')

const useMobile = process.argv.includes("--mobile")
const owner = JSON.parse(fs.readFileSync('./database/owner.json'))

const store = makeInMemoryStore({ logger: pino().child({ level: 'silent', stream: 'store' }) })

const WA_WEB_VERSION = Object.freeze([2, 3000, 1058029178])
const MAX_PAIRING_RETRIES = 5
const MAX_RECONNECT_RETRIES = 10
const MAX_SENT_MESSAGE_CACHE = 500

const sentMessageCache = new Map()
const metrics = {
    startedAt: processStartedAt,
    messagesReceived: 0,
    commandsDetected: 0,
    messagesSent: 0,
    broadcastsSent: 0,
    errors: 0,
}
global.IbukunMetrics = metrics

/** Structured event stream consumed by the web dashboard (ignored by normal CLI runs). */
function emitWebEvent(type, data = {}) {
    if (!webEventsEnabled) return
    try {
        process.stdout.write(`\n@@IBUKUN_EVENT@@ ${JSON.stringify({ type, ts: Date.now(), ...data })}\n`)
    } catch {}
}

function cacheSentMessage(key, message) {
    if (!key?.id || !message) return
    const cacheKey = `${key.remoteJid || ''}:${key.id}`
    sentMessageCache.set(cacheKey, message)
    if (sentMessageCache.size > MAX_SENT_MESSAGE_CACHE) {
        const oldestKey = sentMessageCache.keys().next().value
        if (oldestKey) sentMessageCache.delete(oldestKey)
    }
}

async function lookupStoredMessage(key) {
    if (!key?.id) return undefined
    const cacheKey = `${key.remoteJid || ''}:${key.id}`
    if (sentMessageCache.has(cacheKey)) {
        return sentMessageCache.get(cacheKey)
    }
    try {
        if (store && typeof store.loadMessage === 'function' && key.remoteJid) {
            const loaded = await store.loadMessage(key.remoteJid, key.id)
            if (loaded?.message) return loaded.message
        }
    } catch {}
    return undefined
}

function isValidRecipientJid(jid) {
    if (typeof jid !== 'string') return false
    const trimmed = jid.trim()
    if (!trimmed) return false
    return /^[^@\s]+@(s\.whatsapp\.net|g\.us|lid|newsletter|broadcast)$/.test(trimmed)
}

function sanitizeSendOptions(options) {
    if (!options || typeof options !== 'object') return {}
    const clean = { ...options }
    // Hapus opsi usang/non-standar yang tidak valid di protokol Baileys modern
    if ('userAgent' in clean) delete clean.userAgent
    // Validasi quoted message: harus memiliki key (remoteJid & id) serta message
    if ('quoted' in clean) {
        const q = clean.quoted
        const validQuoted = Boolean(
            q &&
            typeof q === 'object' &&
            q.key &&
            typeof q.key.id === 'string' &&
            q.key.id.length > 0 &&
            typeof q.key.remoteJid === 'string' &&
            q.key.remoteJid.length > 0 &&
            q.message &&
            typeof q.message === 'object'
        )
        if (!validQuoted) {
            delete clean.quoted
        }
    }
    return clean
}

function unwrapMessageContainer(rawMessage) {
    let msg = rawMessage
    let depth = 0
    while (msg && typeof msg === 'object' && depth < 5) {
        depth++
        if (msg.ephemeralMessage?.message) {
            msg = msg.ephemeralMessage.message
            continue
        }
        if (msg.viewOnceMessage?.message) {
            msg = msg.viewOnceMessage.message
            continue
        }
        if (msg.viewOnceMessageV2?.message) {
            msg = msg.viewOnceMessageV2.message
            continue
        }
        if (msg.viewOnceMessageV2Extension?.message) {
            msg = msg.viewOnceMessageV2Extension.message
            continue
        }
        if (msg.documentWithCaptionMessage?.message) {
            msg = msg.documentWithCaptionMessage.message
            continue
        }
        break
    }
    return msg
}

function getChatTypeLabel(jid) {
    if (typeof jid !== 'string') return 'unknown'
    if (jid === 'status@broadcast') return 'status'
    if (jid.endsWith('@g.us')) return 'group'
    if (jid.endsWith('@newsletter')) return 'newsletter'
    return 'private'
}

function extractCommandName(m, cmdPrefix = '.') {
    if (!m || !m.message) return null
    const text = (typeof m.body === 'string' && m.body) || (typeof m.text === 'string' && m.text) || ''
    const trimmed = text.trim()
    if (!trimmed.startsWith(cmdPrefix)) return null
    const cmd = trimmed.slice(cmdPrefix.length).trim().split(/\s+/)[0]?.toLowerCase()
    return cmd || null
}

let activeSocket = null
let socketGeneration = 0
let isConnecting = false
let pairingInProgress = false
let pairingRequestedForGen = -1
let activePairingPhone = null
let reconnectTimer = null
let reconnectAttempts = 0
let pairingFailureCount = 0
let sewaInterval = null
let hasStartedSpinner = false
let connectionStage = 'IDLE'
let controlServer = null
let controlPort = null
let isShuttingDown = false
let lastConnectedUser = null

// Optional test hooks (no-op in production; allows deterministic verification without mutating runtime)
let _testHooks = null
function __setTestHooks(hooks) {
    _testHooks = hooks || null
}

function validateWAWebVersionCompatibility(version = WA_WEB_VERSION, baileysMod = baileys) {
    if (
        !Array.isArray(version) ||
        version.length !== 3 ||
        version[0] !== 2 ||
        !Number.isInteger(version[1]) || version[1] < 3000 ||
        !Number.isInteger(version[2]) || Number.isNaN(version[2]) || version[2] <= 0
    ) {
        throw new Error(`[VERSION ERROR] Invalid WhatsApp Web version format: ${JSON.stringify(version)}. Required format: [2, 3000, <revision>].`)
    }

    if (!baileysMod || (typeof baileysMod.default !== 'function' && typeof baileysMod.makeWASocket !== 'function')) {
        throw new Error('[VERSION ERROR] The Baileys library (cantarelllaa) does not export a valid makeWASocket.')
    }

    if (typeof baileysMod.generateRegistrationNode === 'function' && typeof baileysMod.initAuthCreds === 'function') {
        const testConfig = {
            ...(baileysMod.DEFAULT_CONNECTION_CONFIG || {}),
            version: [...version],
            browser: baileysMod.Browsers ? baileysMod.Browsers.ubuntu('Chrome') : ['Ubuntu', 'Chrome', '22.04.4']
        }
        const regNode = baileysMod.generateRegistrationNode(baileysMod.initAuthCreds(), testConfig)
        const appVer = regNode?.userAgent?.appVersion
        if (
            !appVer ||
            Number(appVer.primary) !== version[0] ||
            Number(appVer.secondary) !== version[1] ||
            Number(appVer.tertiary) !== version[2]
        ) {
            throw new Error(
                `[VERSION ERROR] WhatsApp Web version [${version.join(', ')}] is not compatible with the installed Baileys (appVersion mismatch: ${JSON.stringify(appVer)}).`
            )
        }
    }

    return [...version]
}

function normalizePhoneNumber(input) {
    if (input === null || input === undefined) return null
    let cleaned = String(input).replace(/\D/g, '')
    if (!cleaned) return null
    const countryCode = String(process.env.DEFAULT_COUNTRY_CODE || '').replace(/\D/g, '')
    if (cleaned.startsWith('0') && countryCode) {
        cleaned = countryCode + cleaned.slice(1)
    }
    if (cleaned.length < 10 || cleaned.length > 16) {
        return null
    }
    return cleaned
}

function isSocketOpen(sock) {
    if (!sock || !sock.ws) return false
    if (sock.ws.isClosed || sock.ws.isClosing) return false
    return Boolean(sock.ws.isOpen || sock.ws.socket?.readyState === 1)
}

function askQuestion(promptText) {
    if (_testHooks && typeof _testHooks.askQuestion === 'function') {
        return _testHooks.askQuestion(promptText)
    }
    return new Promise((resolve) => {
        let answered = false
        const rl = readline.createInterface({
            input: process.stdin,
            output: process.stdout,
            terminal: false
        })
        if (promptText) {
            process.stdout.write(promptText)
        }
        rl.question('', (answer) => {
            answered = true
            rl.close()
            resolve(answer)
        })
        rl.on('close', () => {
            if (!answered) resolve(null)
        })
        rl.on('SIGINT', () => {
            rl.close()
            process.exit(0)
        })
    })
}

async function resolvePairingPhoneNumber() {
    if (activePairingPhone) return activePairingPhone

    const configured = process.env.PAIRING_NUMBER || global.pairingNumber
    if (configured) {
        const normalized = normalizePhoneNumber(configured)
        if (normalized) {
            activePairingPhone = normalized
            console.log(color(`[PAIRING] Using configured number: ${activePairingPhone}`, 'cyan'))
            emitWebEvent('pairing_phone', { phone: activePairingPhone })
            return activePairingPhone
        }
        console.log(color(`[PAIRING] Configured number is invalid (${configured}), falling back to manual input.`, 'yellow'))
    }

    connectionStage = 'AWAITING_PHONE'
    emitWebEvent('pairing_phone', { phone: null })
    for (let attempt = 1; attempt <= 5; attempt++) {
        console.log('')
        console.log(color('Enter the WhatsApp number to pair', 'cyan'))
        console.log(color('Example: 628xxxxxxxxxx', 'yellow'))
        console.log('')
        const raw = await askQuestion('Number: ')
        if (raw === null) {
            console.error(color('[PAIRING] stdin closed before a number was entered. Cancelling pairing.', 'red'))
            emitWebEvent('pairing_failed', { reason: 'no_phone_input' })
            return null
        }
        const normalized = normalizePhoneNumber(raw)
        if (normalized) {
            activePairingPhone = normalized
            console.log(color(`[PAIRING] Valid number: ${activePairingPhone}. Preparing WhatsApp socket...`, 'green'))
            emitWebEvent('pairing_phone', { phone: activePairingPhone })
            return activePairingPhone
        }
        console.log(color(`[PAIRING] Invalid number ("${String(raw).trim()}"). Use the international format, 10-16 digits without + or spaces (Example: 628xxxxxxxxxx).`, 'red'))
    }
    console.error(color('[PAIRING] Too many invalid number attempts. Cancelling pairing.', 'red'))
    emitWebEvent('pairing_failed', { reason: 'invalid_phone' })
    return null
}

function cleanupActiveSocket(reasonLabel = 'cleanup') {
    if (reconnectTimer) {
        clearTimeout(reconnectTimer)
        reconnectTimer = null
    }
    const oldSock = activeSocket
    activeSocket = null
    pairingInProgress = false
    if (!oldSock) return
    try {
        const events = [
            'connection.update',
            'creds.update',
            'messages.upsert',
            'messages.update',
            'contacts.update',
            'groups.update',
            'group-participants.update',
            'call'
        ]
        for (const evName of events) {
            try { oldSock.ev?.removeAllListeners?.(evName) } catch {}
        }
    } catch {}
    try {
        if (oldSock.ws && !oldSock.ws.isClosed && !oldSock.ws.isClosing) {
            oldSock.ws.close()
        }
    } catch {}
    if (global.Ibukun === oldSock) {
        global.Ibukun = null
    }
    console.log(color(`[SOCKET] Old socket cleaned up (${reasonLabel}).`, 'yellow'))
}

function scheduleReconnect(reasonTag, { isPairingFlow = false, immediateMs = null } = {}) {
    if (reconnectTimer) {
        console.log(color(`[RECONNECT] Reconnect already scheduled, skipping duplicate (${reasonTag}).`, 'yellow'))
        return false
    }

    if (isPairingFlow) {
        if (pairingFailureCount >= MAX_PAIRING_RETRIES) {
            console.error(color(`[PAIRING] Maximum pairing attempts (${MAX_PAIRING_RETRIES}x) reached (${reasonTag}). Stopping automatic retries to avoid an error 428 loop.`, 'red'))
            emitWebEvent('pairing_failed', {
                reason: 'max_retries',
                detail: reasonTag,
                attempts: pairingFailureCount,
                retryable: false
            })
            return false
        }
    } else {
        reconnectAttempts++
        if (reconnectAttempts > MAX_RECONNECT_RETRIES) {
            console.error(color(`[RECONNECT] Maximum reconnect attempts (${MAX_RECONNECT_RETRIES}x) reached (${reasonTag}). Stopping automatic retries.`, 'red'))
            return false
        }
    }

    const attemptNum = isPairingFlow ? Math.max(1, pairingFailureCount) : Math.max(1, reconnectAttempts)
    const backoffMs = immediateMs !== null
        ? immediateMs
        : (_testHooks && typeof _testHooks.reconnectDelayMs === 'number'
            ? _testHooks.reconnectDelayMs
            : Math.min(15000, 2000 * attemptNum))

    console.log(color(`[RECONNECT] Scheduling reconnect in ${backoffMs}ms (reason: ${reasonTag}, attempt: ${attemptNum}/${isPairingFlow ? MAX_PAIRING_RETRIES : MAX_RECONNECT_RETRIES})...`, 'yellow'))
    emitWebEvent('reconnect', {
        delayMs: backoffMs,
        reason: reasonTag,
        attempt: attemptNum,
        maxAttempts: isPairingFlow ? MAX_PAIRING_RETRIES : MAX_RECONNECT_RETRIES,
        isPairingFlow
    })
    reconnectTimer = setTimeout(() => {
        reconnectTimer = null
        if (isShuttingDown) return
        IbukunID().catch((err) => {
            console.error(color(`[RECONNECT] Failed to restart IbukunID: ${err?.message || err}`, 'red'))
        })
    }, backoffMs)
    return true
}

function getPairingState() {
    return {
        socketGeneration,
        hasActiveSocket: Boolean(activeSocket),
        isConnecting,
        pairingInProgress,
        pairingRequestedForGen,
        activePairingPhone,
        reconnectAttempts,
        pairingFailureCount,
        hasPendingReconnect: Boolean(reconnectTimer),
        connectionStage,
        waWebVersion: [...WA_WEB_VERSION]
    }
}

function __resetPairingStateForTests() {
    cleanupActiveSocket('test-reset')
    socketGeneration = 0
    isConnecting = false
    pairingInProgress = false
    pairingRequestedForGen = -1
    activePairingPhone = null
    reconnectAttempts = 0
    pairingFailureCount = 0
    connectionStage = 'IDLE'
    if (sewaInterval) {
        clearInterval(sewaInterval)
        sewaInterval = null
    }
    hasStartedSpinner = false
}

require('./Ibukun.js')
nocache('../Ibukun.js', module => console.log(color('[ CHANGE ]', 'green'), color(`'${module}'`, 'green'), 'Updated'))

async function IbukunID() {
    if (isConnecting) {
        console.log(color('[SOCKET] Connection initialization is still in progress, preventing duplicate socket creation.', 'yellow'))
        return activeSocket
    }

    isConnecting = true
    const currentGen = ++socketGeneration
    let pairingFallbackTimer = null
    let historySyncNoticeLogged = false

    try {
        const startupDelayMs = _testHooks && typeof _testHooks.startupDelayMs === 'number' ? _testHooks.startupDelayMs : 0
        if (startupDelayMs > 0) await delay(startupDelayMs)

        // Pastikan tidak ada socket lama yang masih terbuka sebelum membuat socket baru
        cleanupActiveSocket(`before-connect-gen-${currentGen}`)

        const authDir = (_testHooks && _testHooks.sessionDir) || `./${sessionName}`
        const authLoader = (_testHooks && _testHooks.useMultiFileAuthState) || useMultiFileAuthState
        const { saveCreds, state } = await authLoader(authDir)

        const isRegistered = Boolean(state?.creds?.registered && state?.creds?.me?.id)

        // Jika pairing sebelumnya terputus di tengah jalan (registered=false tapi creds.me terlanjur terisi),
        // reset hanya field in-memory me/pairingCode agar Baileys mengirim RegistrationNode, bukan LoginNode (penyebab 401/428 loop),
        // TANPA menghapus folder session/auth.
        if (!isRegistered && state?.creds && (state.creds.me || state.creds.pairingCode)) {
            console.log(color('[AUTH] Incomplete pairing state detected (session not yet valid/registered). Normalizing the registration state without deleting the session folder.', 'yellow'))
            state.creds.me = undefined
            state.creds.pairingCode = undefined
            state.creds.registered = false
            try { await saveCreds() } catch {}
        }

        // Strictly validate the pinned WA Web version — never silently override with fetchLatestBaileysVersion()
        const targetVersion = (_testHooks && _testHooks.waWebVersionOverride !== undefined)
            ? _testHooks.waWebVersionOverride
            : WA_WEB_VERSION
        const version = validateWAWebVersionCompatibility(targetVersion, baileys)
        console.log(color(`[SYSTEM] WhatsApp Web Version: [${version.join(', ')}] (fixed, compatible with cantarelllaa)`, 'cyan'))

        // Resolve & validate the phone number BEFORE creating the socket so the WebSocket does not time out while waiting for input
        if (!isRegistered && pairingCode) {
            const targetPhone = await resolvePairingPhoneNumber()
            if (!targetPhone) {
                console.error(color('[PAIRING] No phone number available. Aborting connection safely.', 'red'))
                emitWebEvent('pairing_failed', { reason: 'no_phone' })
                return null
            }
        } else if (isRegistered) {
            console.log(color(`[AUTH] Valid session found in "${authDir}" (${state.creds.me.id}). Connecting directly without asking for a number or pairing code...`, 'cyan'))
        }

        const msgRetryCounterCache = new NodeCache()
        connectionStage = 'CONNECTING'

        const socketFactory = (_testHooks && _testHooks.makeWASocket) || makeWASocket
        const Ibukun = socketFactory({
            version,
            logger: pino({ level: 'silent' }),
            printQRInTerminal: !pairingCode && !(webEventsEnabled && useQrPairing), // QR is streamed to the dashboard when web events are enabled
            mobile: useMobile, // mobile api (prone to bans)
            browser: Browsers ? Browsers.ubuntu('Chrome') : [ "Ubuntu", "Chrome", "22.04.4" ],
            patchMessageBeforeSending: (message) => {
                const requiresPatch = !!(
                    message.buttonsMessage ||
                    message.templateMessage ||
                    message.listMessage
                );
                if (requiresPatch) {
                    message = {
                        viewOnceMessage: {
                            message: {
                                messageContextInfo: {
                                    deviceListMetadataVersion: 2,
                                    deviceListMetadata: {},
                                },
                                ...message,
                            },
                        },
                    };
                }
                return message;
            },
            auth: {
                creds: state.creds,
                keys: makeCacheableSignalKeyStore(state.keys, pino({ level: "silent" }).child({ level: "fatal" })),
            },
            connectTimeoutMs: 60000,
            keepAliveIntervalMs: 30000,
            emitOwnEvents: true,
            fireInitQueries: true,
            generateHighQualityLinkPreview: true,
            syncFullHistory: false,
            markOnlineOnConnect: true,
            // Skip WhatsApp history backfill. While history sync is pending Baileys keeps its event
            // buffer held ("Syncing chats"), which stalls live incoming messages. Going Online
            // immediately lets messages.upsert flow right after connect.
            shouldSyncHistoryMessage: () => {
                if (!historySyncNoticeLogged) {
                    historySyncNoticeLogged = true
                    console.log(color('[SYNC] History sync disabled — going Online immediately to process messages.', 'cyan'))
                }
                return false
            },
            getMessage: async (key) => {
                return await lookupStoredMessage(key);
            },
            msgRetryCounterCache, // Resolve waiting messages
            maxMsgRetryCount: 3, // Batasi retry pesan agar tidak infinite loop
            defaultQueryTimeoutMs: undefined, // for this issues https://github.com/WhiskeySockets/Baileys/issues/276
        })

        activeSocket = Ibukun
        global.Ibukun = Ibukun
        Ibukun.public = global.publicMode !== false // public <true> or self <false> mode, driven by runtime config
        Ibukun.decodeJid = (jid) => {
            if (!jid) return jid
            if (/:\d+@/gi.test(jid)) {
                let decode = jidDecode(jid) || {}
                return (decode.user && decode.server && decode.user + '@' + decode.server) || jid
            }
            return jid
        }

        const clearPairingFallbackTimer = () => {
            if (pairingFallbackTimer) {
                clearTimeout(pairingFallbackTimer)
                pairingFallbackTimer = null
            }
        }

        // 1. Daftarkan creds.update PERTAMA KALI sebelum pairing/event lain agar session & pairing creds selalu tersimpan
        Ibukun.ev.on('creds.update', async () => {
            if (currentGen !== socketGeneration) return
            try {
                await saveCreds()
            } catch (err) {
                console.error(color(`[AUTH] Failed to save credentials: ${err?.message || err}`, 'red'))
            }
        })

        store.bind(Ibukun.ev)

        richfix.install(Ibukun)
        const _sendMessage = Ibukun.sendMessage.bind(Ibukun)
        const getOwnPnJid = () => {
            try {
                const ownPn = String(state?.creds?.me?.id || '').split('@')[0].split(':')[0]
                return ownPn ? `${ownPn}@s.whatsapp.net` : ''
            } catch {
                return ''
            }
        }
        // Fallback for own-PN self-chat sends: mirrors the manual relay path that works for
        // interactive menus (generate message, then relayMessage the proto payload directly).
        const sendToSelfViaRelay = async (jid, content, cleanOpts) => {
            const raw = await generateWAMessage(jid, content, {
                userJid: Ibukun.user?.id,
                quoted: cleanOpts.quoted,
                upload: Ibukun.waUploadToServer,
                ...(cleanOpts.ephemeralExpiration ? { ephemeralExpiration: cleanOpts.ephemeralExpiration } : {}),
            })
            await Ibukun.relayMessage(jid, raw.message, { messageId: raw.key.id })
            return raw
        }
        Ibukun.sendMessage = async (jid, content, options = {}) => {
            const targetType = getChatTypeLabel(jid)
            if (!isValidRecipientJid(jid)) {
                const err = new Boom(`Invalid recipient JID: ${String(jid)}`, { statusCode: 400 })
                metrics.errors++
                console.error(color(`[MSG:SEND_FAIL] Invalid target (type=${targetType}): ${err.message}`, 'red'))
                throw err
            }
            if (!content || typeof content !== 'object') {
                const err = new Boom('Message payload must be a valid object', { statusCode: 400 })
                metrics.errors++
                console.error(color(`[MSG:SEND_FAIL] Invalid payload (type=${targetType}): ${err.message}`, 'red'))
                throw err
            }
            if (!isSocketOpen(Ibukun)) {
                const err = new Boom('Socket closed while trying to send a message', { statusCode: DisconnectReason.connectionClosed })
                metrics.errors++
                console.error(color(`[MSG:SEND_FAIL] Socket closed (type=${targetType}, gen=${currentGen}): ${err.message}`, 'red'))
                throw err
            }

            const cleanOpts = sanitizeSendOptions(options)
            const ownPnJid = getOwnPnJid()
            const isSelfPn = Boolean(ownPnJid && typeof jid === 'string' && jid === ownPnJid)
            const finishSend = (result, via) => {
                if (result?.key && result?.message) {
                    cacheSentMessage(result.key, result.message)
                }
                metrics.messagesSent++
                const sentId = result?.key?.id || 'unknown'
                console.log(color(`[MSG:SEND_OK] type=${targetType} id=${sentId} to=${jid} quoted=${Boolean(cleanOpts.quoted)} via=${via}`, 'green'))
                return result
            }
            try {
                return finishSend(await _sendMessage(jid, content, cleanOpts), 'sendMessage')
            } catch (err) {
                let fallbackErr = null
                if (isSelfPn) {
                    try {
                        return finishSend(await sendToSelfViaRelay(jid, content, cleanOpts), 'self-relay')
                    } catch (e) {
                        fallbackErr = e
                    }
                }
                metrics.errors++
                const status = err?.output?.statusCode || err?.statusCode || 'unknown'
                const reason = err?.message || String(err)
                const fallbackNote = fallbackErr ? ` fallback=${fallbackErr?.message || String(fallbackErr)}` : ''
                console.error(color(`[MSG:SEND_FAIL] type=${targetType} status=${status} to=${jid} reason=${reason}${fallbackNote}`, 'red'))
                throw err
            }
        }

        // Fungsi permintaan pairing code yang terproteksi (anti-duplikat, anti-socket-tertutup, anti-crash)
        const triggerPairingCode = async (triggerSource) => {
            if (currentGen !== socketGeneration || activeSocket !== Ibukun) {
                console.log(color(`[PAIRING] Ignoring trigger "${triggerSource}" from an old socket (gen ${currentGen} != ${socketGeneration}).`, 'yellow'))
                return null
            }
            if (!pairingCode || Ibukun.authState?.creds?.registered) {
                return null
            }
            if (pairingInProgress) {
                console.log(color(`[PAIRING] Pairing request already in progress (${triggerSource}), preventing concurrent calls.`, 'yellow'))
                return null
            }
            if (pairingRequestedForGen === currentGen) {
                console.log(color(`[PAIRING] Pairing code already requested for socket gen ${currentGen}, preventing duplicate requests.`, 'yellow'))
                return null
            }
            if (!activePairingPhone) {
                console.error(color('[PAIRING] Target phone number is not set, cancelling requestPairingCode.', 'red'))
                emitWebEvent('pairing_failed', { reason: 'missing_phone' })
                return null
            }
            if (!isSocketOpen(Ibukun)) {
                console.log(color(`[PAIRING] Socket is not open yet on trigger "${triggerSource}", deferring until ready.`, 'yellow'))
                return null
            }

            clearPairingFallbackTimer()
            pairingInProgress = true
            pairingRequestedForGen = currentGen

            try {
                // Jeda singkat agar handshake Noise selesai sepenuhnya sebelum mengirim IQ pairing
                const settleMs = _testHooks && typeof _testHooks.pairingSettleMs === 'number' ? _testHooks.pairingSettleMs : 400
                if (settleMs > 0) await delay(settleMs)

                // Re-check that the socket is still active & open right before sending the pairing node
                if (currentGen !== socketGeneration || activeSocket !== Ibukun) {
                    console.log(color(`[PAIRING] Socket gen ${currentGen} was replaced/cleaned before requestPairingCode, skipping.`, 'yellow'))
                    return null
                }
                if (!isSocketOpen(Ibukun)) {
                    throw new Boom('Socket closed before requestPairingCode was sent', {
                        statusCode: DisconnectReason.connectionClosed
                    })
                }

                console.log(color(`[PAIRING] Requesting an authentic pairing code from Baileys for ${activePairingPhone} (stage: ${triggerSource}, gen: ${currentGen})...`, 'cyan'))

                // Do NOT pass a fake custom pairKey so Baileys generates the real Crockford Base32 code accepted by WhatsApp
                const rawCode = await Ibukun.requestPairingCode(activePairingPhone)
                if (!rawCode || typeof rawCode !== 'string' || !rawCode.trim()) {
                    throw new Error('WhatsApp server returned an empty pairing code.')
                }

                const cleanCode = rawCode.trim().toUpperCase()
                const formattedCode = cleanCode.match(/.{1,4}/g)?.join("-") || cleanCode
                pairingFailureCount = 0
                connectionStage = 'CODE_DISPLAYED'
                console.log(color('\n╭──────────────────────────────────────────────╮', 'green'))
                console.log(color(`│  PAIRING CODE : ${formattedCode.padEnd(28)} │`, 'green'))
                console.log(color(`│  PHONE NUMBER : ${activePairingPhone.padEnd(28)} │`, 'green'))
                console.log(color('╰──────────────────────────────────────────────╯', 'green'))
                console.log(color('[PAIRING] Enter the code on your phone: WhatsApp > Linked Devices > Link with phone number.', 'cyan'))
                console.log(color('[PAIRING] Waiting for the device to be linked (not CONNECTED yet)...', 'yellow'))
                emitWebEvent('pairing_code', {
                    code: cleanCode,
                    formattedCode,
                    phone: activePairingPhone,
                    expiresInMs: 120000,
                    expiresAt: Date.now() + 120000
                })
                return formattedCode
            } catch (err) {
                const statusCode = err?.output?.statusCode || err?.statusCode || null
                const errMsg = err?.message || String(err)
                pairingFailureCount++

                if (statusCode === 428 || /connection closed/i.test(errMsg)) {
                    console.error(color(`[PAIRING][ERROR 428] Failed to request pairing code during requestPairingCode: ${errMsg} (attempt ${pairingFailureCount}/${MAX_PAIRING_RETRIES})`, 'red'))
                } else {
                    console.error(color(`[PAIRING][ERROR ${statusCode || 'UNKNOWN'}] Failed to request pairing code: ${errMsg} (attempt ${pairingFailureCount}/${MAX_PAIRING_RETRIES})`, 'red'))
                }
                connectionStage = 'PAIRING_FAILED'
                emitWebEvent('pairing_failed', {
                    reason: errMsg,
                    statusCode,
                    attempt: pairingFailureCount,
                    maxAttempts: MAX_PAIRING_RETRIES,
                    retryable: pairingFailureCount < MAX_PAIRING_RETRIES
                })

                // Never show a fake code & never reuse a broken/closed socket
                if (currentGen === socketGeneration && activeSocket === Ibukun) {
                    cleanupActiveSocket(`pairing-failed-${statusCode || 'err'}`)
                    scheduleReconnect(`pairing_error_${statusCode || 'unknown'}`, { isPairingFlow: true })
                }
                return null
            } finally {
                pairingInProgress = false
            }
        }

        // Expose safe trigger on socket for deterministic diagnostics/testing
        Ibukun._triggerPairingCode = triggerPairingCode

        // 2. Daftarkan connection.update SEBELUM pairing dimulai agar event qr / open / close tidak pernah terlewat
        Ibukun.ev.on('connection.update', async (update) => {
            if (currentGen !== socketGeneration || activeSocket !== Ibukun) {
                return
            }

            const {
                connection,
                lastDisconnect,
                qr,
                isNewLogin
            } = update

            try {
                // When QR / pair-device is received on an unregistered session, the Noise handshake & registration are fully ready
                if (qr) {
                    if (pairingCode && !Ibukun.authState?.creds?.registered) {
                        triggerPairingCode('qr-ready').catch(() => {})
                    } else if (!Ibukun.authState?.creds?.registered) {
                        connectionStage = 'QR_DISPLAYED'
                        emitWebEvent('qr', { qr })
                    }
                }

                if (isNewLogin) {
                    connectionStage = 'DEVICE_LINKED'
                    console.log(color('[PAIRING] Device linked successfully! Saving session & waiting for the WhatsApp server to restart the connection...', 'green'))
                    emitWebEvent('device_linked', { phone: activePairingPhone || null })
                    try { await saveCreds() } catch {}
                }

                if (connection === 'close') {
                    clearPairingFallbackTimer()
                    const errObj = lastDisconnect?.error
                    const reason = errObj ? new Boom(errObj)?.output?.statusCode : undefined
                    const errMessage = errObj?.message || 'Unknown disconnect'
                    const currentlyRegistered = Boolean(Ibukun.authState?.creds?.registered)

                    console.log(color(`[CONNECTION] Connection closed (gen=${currentGen}, status=${reason ?? 'unknown'}, registered=${currentlyRegistered}): ${errMessage}`, 'yellow'))
                    emitWebEvent('disconnected', {
                        statusCode: reason ?? null,
                        registered: currentlyRegistered,
                        reason: errMessage
                    })
                    cleanupActiveSocket(`close-${reason ?? 'unknown'}`)

                    if (reason === DisconnectReason.loggedOut) {
                        connectionStage = 'LOGGED_OUT'
                        console.error(color(`[AUTH] Session logged out (401). The session folder is not deleted automatically — remove "${authDir}" manually and restart the bot.`, 'red'))
                        return
                    }
                    if (reason === DisconnectReason.badSession) {
                        console.error(color(`[AUTH] Corrupt session (500). The session folder is not deleted automatically — remove "${authDir}" manually and restart the bot.`, 'red'))
                        return
                    }
                    if (reason === DisconnectReason.connectionReplaced) {
                        console.error(color('[CONNECTION] Connection replaced by another session (440). Stop the other bot instance before restarting.', 'red'))
                        return
                    }
                    if (reason === DisconnectReason.restartRequired) {
                        console.log(color('[CONNECTION] Server requested a restart after pairing/sync (515). Reconnecting with the new session...', 'cyan'))
                        reconnectAttempts = 0
                        pairingFailureCount = 0
                        const restartDelay = _testHooks && typeof _testHooks.reconnectDelayMs === 'number' ? _testHooks.reconnectDelayMs : 1500
                        scheduleReconnect('restart_required_515', { isPairingFlow: false, immediateMs: restartDelay })
                        return
                    }

                    if (!currentlyRegistered) {
                        pairingFailureCount++
                        scheduleReconnect(`pre_auth_close_${reason ?? 'unknown'}`, { isPairingFlow: true })
                    } else if (reason === DisconnectReason.connectionClosed) {
                        console.log(color('[CONNECTION] Connection closed (428 Connection Closed), scheduling a clean reconnect...', 'yellow'))
                        scheduleReconnect('connection_closed_428', { isPairingFlow: false })
                    } else if (reason === DisconnectReason.connectionLost) {
                        console.log(color('[CONNECTION] Connection lost by the server, scheduling a reconnect...', 'yellow'))
                        scheduleReconnect('connection_lost', { isPairingFlow: false })
                    } else if (reason === DisconnectReason.timedOut) {
                        console.log(color('[CONNECTION] Connection timed out, scheduling a reconnect...', 'yellow'))
                        scheduleReconnect('timed_out', { isPairingFlow: false })
                    } else {
                        console.log(color(`[CONNECTION] Disconnected with status ${reason ?? 'unknown'}, scheduling a reconnect...`, 'yellow'))
                        scheduleReconnect(`disconnect_${reason ?? 'unknown'}`, { isPairingFlow: false })
                    }
                    return
                }

                if (connection === "connecting" || update.receivedPendingNotifications == "false") {
                    console.log(color(`\nConnecting...`, 'yellow'))
                }

                if (connection === "open") {
                    clearPairingFallbackTimer()
                    reconnectAttempts = 0
                    pairingFailureCount = 0
                    pairingInProgress = false
                    activePairingPhone = null
                    connectionStage = 'CONNECTED'
                    try { await saveCreds() } catch {}
                    const me = Ibukun.user || {}
                    const meId = Ibukun.decodeJid ? Ibukun.decodeJid(me.id || '') : (me.id || '')
                    const mePhone = String(me.id || meId || '').split(/[:@]/)[0] || null
                    lastConnectedUser = { id: meId || null, name: me.name || null, phone: mePhone }
                    console.log(color(`[CONNECTION] STATUS: CONNECTED — WhatsApp is connected (${Ibukun.user?.id || 'active'}) & session saved!`, 'green'))
                    emitWebEvent('connected', {
                        id: meId || null,
                        name: me.name || null,
                        phone: mePhone,
                        publicMode: Boolean(Ibukun.public)
                    })
                    if (!hasStartedSpinner && (!_testHooks || _testHooks.disableSpinner !== true)) {
                        hasStartedSpinner = true
                        start(`🌊`)
                    }
                    if (!_testHooks || _testHooks.runPostConnect !== false) {
                        loadModule(Ibukun);
                        channelSecurity.onBotConnected(Ibukun).catch(() => {});
                    }
                }
            } catch (err) {
                metrics.errors++
                console.error(color(`[CONNECTION] Error in connection.update handler: ${err?.message || err}`, 'red'))
                if (currentGen === socketGeneration && activeSocket === Ibukun) {
                    cleanupActiveSocket('connection-update-exception')
                    scheduleReconnect('connection_update_exception', { isPairingFlow: !Ibukun.authState?.creds?.registered })
                }
            }
        })

        // Fallback terproteksi: jika pada kondisi tertentu socket sudah OPEN + handshake selesai tetapi event qr tertunda,
        // minta pairing code hanya setelah ws benar-benar terbuka dan belum pernah diminta pada generasi ini.
        if (!isRegistered && pairingCode) {
            const fallbackWaitMs = _testHooks && typeof _testHooks.pairingFallbackMs === 'number' ? _testHooks.pairingFallbackMs : 3500
            const armFallback = () => {
                if (currentGen !== socketGeneration || activeSocket !== Ibukun || pairingRequestedForGen === currentGen) return
                clearPairingFallbackTimer()
                pairingFallbackTimer = setTimeout(() => {
                    pairingFallbackTimer = null
                    if (currentGen === socketGeneration && activeSocket === Ibukun && !Ibukun.authState?.creds?.registered && isSocketOpen(Ibukun)) {
                        triggerPairingCode('ws-open-fallback').catch(() => {})
                    }
                }, fallbackWaitMs)
            }
            if (isSocketOpen(Ibukun)) {
                armFallback()
            } else if (Ibukun.ws && typeof Ibukun.ws.once === 'function') {
                Ibukun.ws.once('open', armFallback)
            }
        }

    // Anti Call
   Ibukun.ev.on('call', async (IbukunPapa) => {
    let botNumber = await Ibukun.decodeJid(Ibukun.user.id)
    let IbukunBotNum = db.settings[botNumber].anticall
    if (!IbukunBotNum) return
    console.log(IbukunPapa)
    for (let IbukunFucks of IbukunPapa) {
    if (IbukunFucks.isGroup == false) {
    if (IbukunFucks.status == "offer") {
    let IbukunBlokMsg = await Ibukun.sendTextWithMentions(IbukunFucks.from, `*${Ibukun.user.name}* can't receive ${IbukunFucks.isVideo ? `video` : `voice` } call. Sorry @${IbukunFucks.from.split('@')[0]} you will be blocked. If accidentally please contact the owner to be unblocked !`)
    Ibukun.sendContact(IbukunFucks.from, global.owner, IbukunBlokMsg)
    await sleep(8000)
    await Ibukun.updateBlockStatus(IbukunFucks.from, "block")
    }
    }
    }
    })
    
Ibukun.ev.on('messages.upsert', async chatUpdate => {
    if (currentGen !== socketGeneration || activeSocket !== Ibukun) return
    const incomingList = Array.isArray(chatUpdate?.messages) ? chatUpdate.messages : []
    if (!incomingList.length) return

    for (const kay of incomingList) {
        try {
            if (!kay || !kay.key) continue
            const msgId = kay.key.id || 'unknown'
            const chatType = getChatTypeLabel(kay.key.remoteJid)

            if (!kay.message) {
                if (kay.messageStubType === 2) {
                    console.log(color(`[MSG:CIPHERTEXT] type=${chatType} id=${msgId} — waiting for secure retry decryption`, 'yellow'))
                }
                continue
            }

            kay.message = unwrapMessageContainer(kay.message)
            if (!kay.message || typeof kay.message !== 'object') continue
            if (chatUpdate.type === 'notify') metrics.messagesReceived++

            if (kay.key.remoteJid === 'status@broadcast') {
                try {
                    if (isSocketOpen(Ibukun)) await Ibukun.readMessages([kay.key])
                } catch (e) {
                    console.warn(color(`[MSG:STATUS_READ_WARN] id=${msgId}: ${e?.message || e}`, 'yellow'))
                }
            } else if (global.autoRead && kay.key && !kay.key.fromMe) {
                try {
                    if (isSocketOpen(Ibukun)) Ibukun.readMessages([kay.key]).catch(() => {})
                } catch {}
            }

            if (!Ibukun.public && !kay.key.fromMe && chatUpdate.type === 'notify') continue
            if (typeof msgId === 'string' && msgId.startsWith('903D') && msgId.length === 14) continue

            const m = smsg(Ibukun, kay, store)
            if (!m || !m.message) continue

            const detectedCmd = extractCommandName(m, prefix)
            console.log(color(`[MSG:RECV] type=${chatType} mtype=${m.mtype || 'unknown'} id=${msgId} fromMe=${Boolean(m.fromMe)} quoted=${Boolean(m.quoted)} remote=${kay.key.remoteJid || ''}`, 'cyan'))
            if (detectedCmd) {
                metrics.commandsDetected++
                console.log(color(`[CMD:DETECTED] cmd=${prefix}${detectedCmd} type=${chatType} id=${msgId}`, 'magenta'))
                console.log(color(`[CMD:START] cmd=${prefix}${detectedCmd} id=${msgId}`, 'blue'))
                emitWebEvent('command', { command: detectedCmd, chatType })
            }

            const handlerFn = (_testHooks && typeof _testHooks.messageHandler === 'function')
                ? _testHooks.messageHandler
                : require('./Ibukun')
            const singleUpdate = { ...chatUpdate, messages: [kay] }
            await Promise.resolve(handlerFn(Ibukun, m, singleUpdate, store))
        } catch (err) {
            metrics.errors++
            const msgId = kay?.key?.id || 'unknown'
            console.error(color(`[MSG:HANDLER_ERROR] id=${msgId} reason=${err?.message || err}`, 'red'))
        }
    }
})
    async function getMessage(key){
        return await lookupStoredMessage(key);
    }
    Ibukun.ev.on('messages.update', async chatUpdate => {
        if (currentGen !== socketGeneration || activeSocket !== Ibukun) return
        try {
            for (const { key, update } of (chatUpdate || [])) {
                if (update?.pollUpdates && !key?.fromMe) {
                    const pollCreation = await getMessage(key)
                    if (pollCreation) {
                        const pollUpdate = await getAggregateVotesInPollMessage({
                            message: pollCreation,
                            pollUpdates: update.pollUpdates,
                        })
                        var toCmd = pollUpdate.filter(v => v.voters.length !== 0)[0]?.name
                        if (toCmd == undefined) continue
                        var prefCmd = prefix + toCmd
                        if (typeof Ibukun.appenTextMessage === 'function') {
                            await Ibukun.appenTextMessage(prefCmd, chatUpdate)
                        }
                    }
                }
            }
        } catch (err) {
            console.error(color(`[MSG:UPDATE_ERROR] ${err?.message || err}`, 'red'))
        }
    })
// === Interval Cek Sewa (singleton agar tidak duplikat saat reconnect) ===
if (!sewaInterval) {
sewaInterval = setInterval(async () => {
    try {
        const sock = activeSocket
        if (!sock || !isSocketOpen(sock)) return
        const now = Date.now()
        for (let x of sewa) {
            if (!x.id) continue
            if (x.expired === "PERMANENT") continue
            let timeLeft = x.expired - now
            if (timeLeft <= 0) {
                try {
                    await sock.groupMetadata(x.id)
                    await sock.sendMessage(x.id, { 
                        text: "⏳ *Rental Period Ended*\n\nThe bot's rental period in this group has ended. The bot will leave automatically.\nThank you for using our service! 🙏" 
                    })
                    await sock.groupLeave(x.id)
                } catch (e) {}
            } else if (timeLeft > 3000000 && timeLeft <= 3600000) {
                 try {
                    await sock.groupMetadata(x.id) 
                    await sock.sendMessage(x.id, { 
                        text: "⚠️ *RENTAL PERIOD WARNING*\n\nThe bot's rental period in this group will end in less than *1 HOUR*.\nContact the Owner soon if you want to extend the duration." 
                    })
                } catch (e) {}
            }
        }
        await remindSewa(sock, sewa)
    } catch (e) {}
}, 600000)
if (sewaInterval.unref) sewaInterval.unref()
}
Ibukun.sendTextWithMentions = async (jid, text, quoted, options = {}) => Ibukun.sendMessage(jid, { text: text, contextInfo: { mentionedJid: [...text.matchAll(/@(\d{0,16})/g)].map(v => v[1] + '@s.whatsapp.net') }, ...options }, { quoted })

Ibukun.decodeJid = (jid) => {
if (!jid) return jid
if (/:\d+@/gi.test(jid)) {
let decode = jidDecode(jid) || {}
return decode.user && decode.server && decode.user + '@' + decode.server || jid
} else return jid
}

Ibukun.ev.on('contacts.update', update => {
for (let contact of update) {
let id = Ibukun.decodeJid(contact.id)
if (store && store.contacts) store.contacts[id] = { id, name: contact.notify }
}
})

Ibukun.ev.on('groups.update', async (update) => {
    try {
        for (let x of update) {
            if (x.id) {
                // kalau approval dimatikan (join langsung)
                if (x.joinApprovalMode === false) {
                    let idx = sewa.findIndex(s => s.id === x.id && s.status === 'pending');
                    if (idx !== -1) {
                        sewa[idx].status = 'active';
                        fs.writeFileSync('./database/sewa.json', JSON.stringify(sewa, null, 2));
                        await Ibukun.sendMessage(x.id, { text: 
                            `✅ Rental is now active!\n\n` +
                            `🏷️ Name : *${await getGcName(x.id)}*\n` +
                            `🆔 ID   : *${x.id}*\n` +
                            `⏳ Duration : *${msToDate(sewa[idx].expired - Date.now())}*`
                        });
                    }
                }
            }
        }
    } catch (e) {
        console.error("groups.update error:", e);
    }
});

Ibukun.getName = (jid, withoutContact  = false) => {
id = Ibukun.decodeJid(jid)
withoutContact = Ibukun.withoutContact || withoutContact 
let v
if (id.endsWith("@g.us")) return new Promise(async (resolve) => {
v = store.contacts[id] || {}
if (!(v.name || v.subject)) v = Ibukun.groupMetadata(id) || {}
resolve(v.name || v.subject || PhoneNumber('+' + id.replace('@s.whatsapp.net', '')).getNumber('international'))
})
else v = id === '0@s.whatsapp.net' ? {
id,
name: 'WhatsApp'
} : id === Ibukun.decodeJid(Ibukun.user.id) ?
Ibukun.user :
(store.contacts[id] || {})
return (withoutContact ? '' : v.name) || v.subject || v.verifiedName || PhoneNumber('+' + jid.replace('@s.whatsapp.net', '')).getNumber('international')
}

Ibukun.parseMention = (text = '') => {
return [...text.matchAll(/@([0-9]{5,16}|0)/g)].map(v => v[1] + '@s.whatsapp.net')
}

Ibukun.sendContact = async (jid, kon, quoted = '', opts = {}) => {
	let list = []
	for (let i of kon) {
	    list.push({
	    	displayName: await Ibukun.getName(i),
	    	vcard: `BEGIN:VCARD\nVERSION:3.0\nN:${await Ibukun.getName(i)}\nFN:${await Ibukun.getName(i)}\nitem1.TEL;waid=${i}:${i}\nitem1.X-ABLabel:Click here to chat\nitem2.EMAIL;type=INTERNET:${ytname}\nitem2.X-ABLabel:YouTube\nitem3.URL:${socialm}\nitem3.X-ABLabel:GitHub\nitem4.ADR:;;${location};;;;\nitem4.X-ABLabel:Region\nEND:VCARD`
	    })
	}
	Ibukun.sendMessage(jid, { contacts: { displayName: `${list.length} Contact`, contacts: list }, ...opts }, { quoted })
    }

Ibukun.setStatus = (status) => {
Ibukun.query({
tag: 'iq',
attrs: {
to: '@s.whatsapp.net',
type: 'set',
xmlns: 'status',
},
content: [{
tag: 'status',
attrs: {},
content: Buffer.from(status, 'utf-8')
}]
})
return status
}

Ibukun.public = global.publicMode !== false // self <false> or public <true> mode, driven by runtime config

Ibukun.sendImage = async (jid, path, caption = '', quoted = '', options) => {
let buffer = Buffer.isBuffer(path) ? path : /^data:.*?\/.*?;base64,/i.test(path) ? Buffer.from(path.split`,`[1], 'base64') : /^https?:\/\//.test(path) ? await (await getBuffer(path)) : fs.existsSync(path) ? fs.readFileSync(path) : Buffer.alloc(0)
return await Ibukun.sendMessage(jid, { image: buffer, caption: caption, ...options }, { quoted })
}

Ibukun.sendImageAsSticker = async (jid, path, quoted, options = {}) => {
let buff = Buffer.isBuffer(path) ? path : /^data:.*?\/.*?;base64,/i.test(path) ? Buffer.from(path.split`,`[1], 'base64') : /^https?:\/\//.test(path) ? await (await getBuffer(path)) : fs.existsSync(path) ? fs.readFileSync(path) : Buffer.alloc(0)
let buffer
if (options && (options.packname || options.author)) {
buffer = await writeExifImg(buff, options)
} else {
buffer = await imageToWebp(buff)
}
await Ibukun.sendMessage(jid, { sticker: { url: buffer }, ...options }, { quoted })
.then( response => {
fs.unlinkSync(buffer)
return response
})
}

Ibukun.sendVideoAsSticker = async (jid, path, quoted, options = {}) => {
let buff = Buffer.isBuffer(path) ? path : /^data:.*?\/.*?;base64,/i.test(path) ? Buffer.from(path.split`,`[1], 'base64') : /^https?:\/\//.test(path) ? await (await getBuffer(path)) : fs.existsSync(path) ? fs.readFileSync(path) : Buffer.alloc(0)
let buffer
if (options && (options.packname || options.author)) {
buffer = await writeExifVid(buff, options)
} else {
buffer = await videoToWebp(buff)
}
await Ibukun.sendMessage(jid, { sticker: { url: buffer }, ...options }, { quoted })
return buffer
}

Ibukun.copyNForward = async (jid, message, forceForward = false, options = {}) => {
let vtype
if (options.readViewOnce) {
message.message = message.message && message.message.ephemeralMessage && message.message.ephemeralMessage.message ? message.message.ephemeralMessage.message : (message.message || undefined)
vtype = Object.keys(message.message.viewOnceMessage.message)[0]
delete(message.message && message.message.ignore ? message.message.ignore : (message.message || undefined))
delete message.message.viewOnceMessage.message[vtype].viewOnce
message.message = {
...message.message.viewOnceMessage.message
}
}
let mtype = Object.keys(message.message)[0]
let content = await generateForwardMessageContent(message, forceForward)
let ctype = Object.keys(content)[0]
let context = {}
if (mtype != "conversation") context = message.message[mtype].contextInfo
content[ctype].contextInfo = {
...context,
...content[ctype].contextInfo
}
const waMessage = await generateWAMessageFromContent(jid, content, options ? {
...content[ctype],
...options,
...(options.contextInfo ? {
contextInfo: {
...content[ctype].contextInfo,
...options.contextInfo
}
} : {})
} : {})
await Ibukun.relayMessage(jid, waMessage.message, { messageId:  waMessage.key.id })
return waMessage
}

Ibukun.downloadAndSaveMediaMessage = async (message, filename, attachExtension = true) => {
let quoted = message.msg ? message.msg : message
let mime = (message.msg || message).mimetype || ''
let messageType = message.mtype ? message.mtype.replace(/Message/gi, '') : mime.split('/')[0]
const stream = await downloadContentFromMessage(quoted, messageType)
let buffer = Buffer.from([])
for await(const chunk of stream) {
buffer = Buffer.concat([buffer, chunk])
}
let type = await FileType.fromBuffer(buffer)
trueFileName = attachExtension ? (filename + '.' + type.ext) : filename
await fs.writeFileSync(trueFileName, buffer)
return trueFileName
}

Ibukun.downloadMediaMessage = async (message) => {
    let msg = message.msg ? message.msg : message
    let mime = msg.mimetype || ''
    let messageType = message.mtype ? message.mtype.replace(/Message/gi, '') : mime.split('/')[0]
    if (!msg.mediaKey) {
        console.log("Media key not found, skipping download.")
        return Buffer.from([]) 
    }

    try {
        const stream = await downloadContentFromMessage(msg, messageType)
        let buffer = Buffer.from([])
        for await(const chunk of stream) {
            buffer = Buffer.concat([buffer, chunk])
        }
        return buffer
    } catch (e) {
        console.error("Error while downloading media:", e.message)
        return Buffer.from([])
    }
}

Ibukun.getFile = async (PATH, save) => {
let res, filename
let data = Buffer.isBuffer(PATH) ? PATH : /^data:.*?\/.*?;base64,/i.test(PATH) ? Buffer.from(PATH.split`,`[1], 'base64') : /^https?:\/\//.test(PATH) ? await (res = await getBuffer(PATH)) : fs.existsSync(PATH) ? (filename = PATH, fs.readFileSync(PATH)) : typeof PATH === 'string' ? PATH : Buffer.alloc(0)
let type = await FileType.fromBuffer(data) || {
mime: 'application/octet-stream',
ext: 'bin'}
const tempDir = path.resolve(__dirname, 'temp')
if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true })
filename = path.join(tempDir, 'file_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6) + '.' + String(type.ext || 'bin').replace(/^\./, ''))
if (data && save) await fs.promises.writeFile(filename, data)
return {
res,
filename,
size: await getSizeMedia(data),
...type,
data}}

Ibukun.sendMedia = async (jid, path, fileName = '', caption = '', quoted = '', options = {}) => {
let types = await Ibukun.getFile(path, true)
let { mime, ext, res, data, filename } = types
if ((res && res.status !== 200) || (Buffer.isBuffer(data) && data.length <= 65536)) {
try { throw { json: JSON.parse(data.toString()) } }
catch (e) { if (e.json) throw e.json }}
let type = '', mimetype = mime, pathFile = filename
if (options.asDocument) type = 'document'
if (options.asSticker || /webp/.test(mime)) {
let { writeExif } = require('./lib/exif')
let media = { mimetype: mime, data }
pathFile = await writeExif(media, { packname: options.packname ? options.packname : global.packname, author: options.author ? options.author : global.author, categories: options.categories ? options.categories : [] })
await fs.promises.unlink(filename)
type = 'sticker'
mimetype = 'image/webp'}
else if (/image/.test(mime)) type = 'image'
else if (/video/.test(mime)) type = 'video'
else if (/audio/.test(mime)) type = 'audio'
else type = 'document'
await Ibukun.sendMessage(jid, { [type]: { url: pathFile }, caption, mimetype, fileName, ...options }, { quoted, ...options })
return fs.promises.unlink(pathFile)}

Ibukun.sendText = (jid, text, quoted = '', options) => Ibukun.sendMessage(jid, { text: text, ...options }, { quoted })

Ibukun.serializeM = (m) => smsg(Ibukun, m, store)

Ibukun.before = (teks) => smsg(Ibukun, m, store)

Ibukun.sendButtonText = (jid, buttons = [], text, footer, quoted = '', options = {}) => {
let buttonMessage = {
text,
footer,
buttons,
headerType: 2,
...options
}
Ibukun.sendMessage(jid, buttonMessage, { quoted, ...options })
}

Ibukun.sendKatalog = async (jid , title = '' , desc = '', gam , options = {}) =>{
let message = await prepareWAMessageMedia({ image: gam }, { upload: Ibukun.waUploadToServer })
const tod = generateWAMessageFromContent(jid,
{"productMessage": {
"product": {
"productImage": message.imageMessage,
"productId": "9999",
"title": title,
"description": desc,
"currencyCode": "INR",
"priceAmount1000": "100000",
"url": `${websitex}`,
"productImageCount": 1,
"salePriceAmount1000": "0"
},
"businessOwnerJid": `${ownernumber}@s.whatsapp.net`
}
}, options)
return Ibukun.relayMessage(jid, tod.message, {messageId: tod.key.id})
} 

Ibukun.send5ButLoc = async (jid , text = '' , footer = '', img, but = [], options = {}) =>{
var template = generateWAMessageFromContent(jid, proto.Message.fromObject({
templateMessage: {
hydratedTemplate: {
"hydratedContentText": text,
"locationMessage": {
"jpegThumbnail": img },
"hydratedFooterText": footer,
"hydratedButtons": but
}
}
}), options)
Ibukun.relayMessage(jid, template.message, { messageId: template.key.id })
}
global.API = (name, path = '/', query = {}, apikeyqueryname) => (name in global.APIs ? global.APIs[name]: name) + path + (query || apikeyqueryname ? '?' + new URLSearchParams(Object.entries({
    ...query, ...(apikeyqueryname ? {
        [apikeyqueryname]: global.APIKeys[name in global.APIs ? global.APIs[name]: name]
    }: {})
})): '')

Ibukun.sendButImg = async (jid, path, teks, fke, but, quoted = null) => {
let img = Buffer.isBuffer(path) ? path : /^data:.*?\/.*?;base64,/i.test(path) ? Buffer.from(path.split`,`[1], 'base64') : /^https?:\/\//.test(path) ? await (await getBuffer(path)) : fs.existsSync(path) ? fs.readFileSync(path) : Buffer.alloc(0)
let fjejfjjjer = {
image: img, 
jpegThumbnail: img,
caption: teks,
fileLength: "1",
footer: fke,
buttons: but,
headerType: 4,
}
Ibukun.sendMessage(jid, fjejfjjjer, quoted ? { quoted } : {})
}

            /**
             * Send Media/File with Automatic Type Specifier
             * @param {String} jid
             * @param {String|Buffer} path
             * @param {String} filename
             * @param {String} caption
             * @param {import('@adiwajshing/baileys').proto.WebMessageInfo} quoted
             * @param {Boolean} ptt
             * @param {Object} options
             */
Ibukun.sendFile = async (jid, path, filename = '', caption = '', quoted, ptt = false, options = {}) => {
  let type = await Ibukun.getFile(path, true);
  let { res, data: file, filename: pathFile } = type;

  if (res && res.status !== 200 || file.length <= 65536) {
    try {
      throw {
        json: JSON.parse(file.toString())
      };
    } catch (e) {
      if (e.json) throw e.json;
    }
  }

  let opt = {
    filename
  };

  if (quoted) opt.quoted = quoted;
  if (!type) options.asDocument = true;

  let mtype = '',
    mimetype = type.mime,
    convert;

  if (/webp/.test(type.mime) || (/image/.test(type.mime) && options.asSticker)) mtype = 'sticker';
  else if (/image/.test(type.mime) || (/webp/.test(type.mime) && options.asImage)) mtype = 'image';
  else if (/video/.test(type.mime)) mtype = 'video';
  else if (/audio/.test(type.mime)) {
    convert = await (ptt ? toPTT : toAudio)(file, type.ext);
    file = convert.data;
    pathFile = convert.filename;
    mtype = 'audio';
    mimetype = 'audio/ogg; codecs=opus';
  } else mtype = 'document';

  if (options.asDocument) mtype = 'document';

  delete options.asSticker;
  delete options.asLocation;
  delete options.asVideo;
  delete options.asDocument;
  delete options.asImage;

  let message = { ...options, caption, ptt, [mtype]: { url: pathFile }, mimetype };
  let m;

  try {
    m = await Ibukun.sendMessage(jid, message, { ...opt, ...options });
  } catch (e) {
    //console.error(e)
    m = null;
  } finally {
    if (!m) m = await Ibukun.sendMessage(jid, { ...message, [mtype]: file }, { ...opt, ...options });
    file = null;
    return m;
  }
}
Ibukun.ev.on('group-participants.update', async (anu) => {
const { welcome } = require ('./lib/welcome')
const iswel = _welcome.includes(anu.id)
const isLeft = _left.includes(anu.id)
welcome(iswel, isLeft, Ibukun, anu)
})
const antidelete = require('./lib/antidelete')
antidelete.registerListener(Ibukun)
Ibukun.sendFileUrl = async (jid, url, caption, quoted, options = {}) => {
      let mime = '';
      let res = await axios.head(url)
      mime = res.headers['content-type']
      if (mime.split("/")[1] === "gif") {
     return Ibukun.sendMessage(jid, { video: await getBuffer(url), caption: caption, gifPlayback: true, ...options}, { quoted: quoted, ...options})
      }
      let type = mime.split("/")[0]+"Message"
      if(mime === "application/pdf"){
     return Ibukun.sendMessage(jid, { document: await getBuffer(url), mimetype: 'application/pdf', caption: caption, ...options}, { quoted: quoted, ...options })
      }
      if(mime === "image/webp"){
     return Ibukun.sendMessage(jid, { sticker: await getBuffer(url), ...options}, { quoted: quoted, ...options })
      }
      if(mime.split("/")[0] === "image"){
     return Ibukun.sendMessage(jid, { image: await getBuffer(url), caption: caption, ...options}, { quoted: quoted, ...options})
      }
      if(mime.split("/")[0] === "video"){
     return Ibukun.sendMessage(jid, { video: await getBuffer(url), caption: caption, mimetype: 'video/mp4', ...options}, { quoted: quoted, ...options })
      }
      if(mime.split("/")[0] === "audio"){
     return Ibukun.sendMessage(jid, { audio: await getBuffer(url), caption: caption, mimetype: 'audio/mpeg', ...options}, { quoted: quoted, ...options })
      }
      }
      
      /**
     * 
     * @param {*} jid 
     * @param {*} name 
     * @param [*] values 
     * @returns 
     */
    Ibukun.sendPoll = (jid, name = '', values = [], selectableCount = 1) => { return Ibukun.sendMessage(jid, { poll: { name, values, selectableCount }}) }

return Ibukun

    } catch (err) {
        const msg = err?.message || String(err)
        metrics.errors++
        console.error(color(`[SOCKET] Fatal error while initializing IbukunID (gen=${currentGen}): ${msg}`, 'red'))
        if (pairingFallbackTimer) {
            clearTimeout(pairingFallbackTimer)
            pairingFallbackTimer = null
        }
        // Jangan retry jika error berasal dari ketidakcocokan versi WhatsApp Web yang ditentukan
        if (msg.includes('[VERSION ERROR]')) {
            cleanupActiveSocket('version-incompatible')
            return null
        }
        const wasRegistered = Boolean(activeSocket?.authState?.creds?.registered)
        if (currentGen === socketGeneration) {
            cleanupActiveSocket('init-exception')
            if (!wasRegistered) pairingFailureCount++
            scheduleReconnect('init_exception', { isPairingFlow: !wasRegistered })
        }
        return null
    } finally {
        isConnecting = false
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Localhost control API (used exclusively by the IBUKUN MD dashboard)
// ─────────────────────────────────────────────────────────────────────────────

const CONTROL_MAX_BODY_BYTES = 256 * 1024
const BROADCAST_MAX_TARGETS = 100
const SEND_TEXT_MAX = 8000

function getActiveSocket() {
    return activeSocket
}

function getMetrics() {
    return {
        ...metrics,
        uptimeMs: Date.now() - processStartedAt,
        messagesSent: metrics.messagesSent,
    }
}

function getControlStatus() {
    const sock = activeSocket
    const open = isSocketOpen(sock)
    return {
        ok: true,
        startedAt: processStartedAt,
        uptimeMs: Date.now() - processStartedAt,
        connectionStage,
        connected: open && connectionStage === 'CONNECTED',
        socketOpen: open,
        publicMode: Boolean(sock?.public ?? (global.publicMode !== false)),
        pairing: getPairingState(),
        user: connectionStage === 'CONNECTED' ? lastConnectedUser : null,
        metrics: getMetrics(),
        session: {
            registered: Boolean(sock?.authState?.creds?.registered || lastConnectedUser?.id),
            authDir: `./${sessionName}`,
        },
        pid: process.pid,
        node: process.version,
    }
}

function controlJson(res, status, payload) {
    const body = JSON.stringify(payload)
    res.writeHead(status, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
        'content-length': Buffer.byteLength(body),
    })
    res.end(body)
}

function verifyControlToken(req, expected) {
    const provided = req.headers['x-ibukun-token']
    if (typeof provided !== 'string') return false
    const a = Buffer.from(provided)
    const b = Buffer.from(expected)
    if (a.length !== b.length) return false
    try {
        return crypto.timingSafeEqual(a, b)
    } catch {
        return false
    }
}

function readControlBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = []
        let size = 0
        req.on('data', (chunk) => {
            size += chunk.length
            if (size > CONTROL_MAX_BODY_BYTES) {
                reject(Object.assign(new Error('Request body too large'), { statusCode: 413 }))
                req.destroy()
                return
            }
            chunks.push(chunk)
        })
        req.on('end', () => {
            if (!chunks.length) return resolve({})
            try {
                const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
                if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                    return reject(Object.assign(new Error('JSON body must be an object'), { statusCode: 400 }))
                }
                resolve(parsed)
            } catch {
                reject(Object.assign(new Error('Invalid JSON body'), { statusCode: 400 }))
            }
        })
        req.on('error', (err) => reject(err))
    })
}

async function listGroups(sock) {
    const raw = await sock.groupFetchAllParticipating()
    return Object.values(raw || {})
        .map((g) => ({
            id: g.id,
            subject: g.subject || 'Untitled group',
            size: Array.isArray(g.participants) ? g.participants.length : 0,
            announce: Boolean(g.announce),
            restrict: Boolean(g.restrict),
        }))
        .sort((a, b) => a.subject.localeCompare(b.subject))
}

async function handleControlRequest(req, res, expectedToken) {
    if (!verifyControlToken(req, expectedToken)) {
        return controlJson(res, 401, { ok: false, error: 'Unauthorized' })
    }

    const url = new URL(req.url || '/', 'http://127.0.0.1')
    const path = url.pathname
    const method = req.method || 'GET'

    if (method === 'GET' && path === '/status') {
        return controlJson(res, 200, getControlStatus())
    }

    if (method === 'GET' && path === '/groups') {
        const sock = activeSocket
        if (!isSocketOpen(sock) || !sock?.groupFetchAllParticipating) {
            return controlJson(res, 503, { ok: false, error: 'Bot is not connected yet' })
        }
        try {
            const groups = await listGroups(sock)
            return controlJson(res, 200, { ok: true, groups })
        } catch (err) {
            metrics.errors++
            return controlJson(res, 502, { ok: false, error: err?.message || 'Failed to fetch groups' })
        }
    }

    if (method === 'POST' && path === '/send') {
        let body
        try { body = await readControlBody(req) } catch (err) {
            return controlJson(res, err.statusCode || 400, { ok: false, error: err.message })
        }
        const jid = typeof body.jid === 'string' ? body.jid.trim() : ''
        const text = typeof body.text === 'string' ? body.text : ''
        if (!isValidRecipientJid(jid)) {
            return controlJson(res, 400, { ok: false, error: 'Invalid recipient JID' })
        }
        if (!text.trim() || text.length > SEND_TEXT_MAX) {
            return controlJson(res, 400, { ok: false, error: `Message text must be 1-${SEND_TEXT_MAX} characters` })
        }
        const sock = activeSocket
        if (!isSocketOpen(sock)) {
            return controlJson(res, 503, { ok: false, error: 'Bot is not connected yet' })
        }
        try {
            const sent = await sock.sendMessage(jid, { text })
            return controlJson(res, 200, { ok: true, id: sent?.key?.id || null, jid })
        } catch (err) {
            return controlJson(res, 502, { ok: false, error: err?.message || 'Failed to send message' })
        }
    }

    if (method === 'POST' && path === '/broadcast') {
        let body
        try { body = await readControlBody(req) } catch (err) {
            return controlJson(res, err.statusCode || 400, { ok: false, error: err.message })
        }
        const text = typeof body.text === 'string' ? body.text : ''
        if (!text.trim() || text.length > SEND_TEXT_MAX) {
            return controlJson(res, 400, { ok: false, error: `Message text must be 1-${SEND_TEXT_MAX} characters` })
        }
        const sock = activeSocket
        if (!isSocketOpen(sock)) {
            return controlJson(res, 503, { ok: false, error: 'Bot is not connected yet' })
        }
        let targetList = body.targets
        try {
            if (targetList === 'groups') {
                const groups = await listGroups(sock)
                targetList = groups.map((g) => g.id)
            }
        } catch (err) {
            return controlJson(res, 502, { ok: false, error: err?.message || 'Failed to resolve groups' })
        }
        if (!Array.isArray(targetList) || !targetList.length) {
            return controlJson(res, 400, { ok: false, error: 'Provide targets as an array of JIDs or "groups"' })
        }
        const uniqueTargets = [...new Set(targetList.map((j) => (typeof j === 'string' ? j.trim() : '')).filter(Boolean))]
        if (!uniqueTargets.length || uniqueTargets.length > BROADCAST_MAX_TARGETS) {
            return controlJson(res, 400, { ok: false, error: `Broadcast supports 1-${BROADCAST_MAX_TARGETS} targets` })
        }
        const invalid = uniqueTargets.filter((jid) => !isValidRecipientJid(jid))
        if (invalid.length) {
            return controlJson(res, 400, { ok: false, error: `Invalid JID(s): ${invalid.slice(0, 5).join(', ')}` })
        }
        const delayMs = Math.min(5000, Math.max(300, Number(body.delayMs) || 1200))
        const results = []
        let sentCount = 0
        let failedCount = 0
        for (const jid of uniqueTargets) {
            try {
                const sent = await sock.sendMessage(jid, { text })
                sentCount++
                results.push({ jid, ok: true, id: sent?.key?.id || null })
            } catch (err) {
                failedCount++
                results.push({ jid, ok: false, error: err?.message || 'send failed' })
            }
            if (jid !== uniqueTargets[uniqueTargets.length - 1]) {
                await new Promise((r) => setTimeout(r, delayMs))
            }
        }
        metrics.broadcastsSent += sentCount
        emitWebEvent('broadcast_complete', { sent: sentCount, failed: failedCount, total: uniqueTargets.length })
        return controlJson(res, 200, { ok: true, sent: sentCount, failed: failedCount, total: uniqueTargets.length, results })
    }

    return controlJson(res, 404, { ok: false, error: 'Not found' })
}

function startControlServer() {
    return new Promise((resolve, reject) => {
        const token = process.env.IBUKUN_CONTROL_TOKEN
        if (!token || token.length < 16) {
            return reject(new Error('IBUKUN_CONTROL_TOKEN must be set (minimum 16 characters)'))
        }
        if (controlServer) return resolve({ port: controlPort, reused: true })

        const rawPort = process.env.IBUKUN_CONTROL_PORT
        const port = rawPort === undefined || rawPort === '' ? 0 : Number(rawPort)
        if (!Number.isInteger(port) || port < 0 || port > 65535) {
            return reject(new Error('IBUKUN_CONTROL_PORT must be an integer between 0 and 65535'))
        }

        controlServer = http.createServer((req, res) => {
            handleControlRequest(req, res, token).catch((err) => {
                metrics.errors++
                if (!res.headersSent) controlJson(res, 500, { ok: false, error: 'Internal control error' })
                else try { res.end() } catch {}
                console.error(color(`[CONTROL] Request error: ${err?.message || err}`, 'red'))
            })
        })
        controlServer.on('clientError', (err, socket) => {
            try { socket.end('HTTP/1.1 400 Bad Request\r\n\r\n') } catch {}
        })
        controlServer.once('error', (err) => {
            controlServer = null
            controlPort = null
            reject(err)
        })
        controlServer.listen(port, '127.0.0.1', () => {
            const addr = controlServer.address()
            controlPort = addr && typeof addr === 'object' ? addr.port : port
            console.log(color(`[CONTROL] Local dashboard control API listening on 127.0.0.1:${controlPort}`, 'green'))
            emitWebEvent('control_ready', { port: controlPort, pid: process.pid })
            resolve({ port: controlPort })
        })
    })
}

function stopControlServer() {
    return new Promise((resolve) => {
        if (!controlServer) return resolve()
        const srv = controlServer
        controlServer = null
        controlPort = null
        try {
            srv.close(() => resolve())
            if (typeof srv.closeAllConnections === 'function') srv.closeAllConnections()
            setTimeout(resolve, 1500).unref?.()
        } catch {
            resolve()
        }
    })
}

function shutdownBot(signal = 'SIGTERM') {
    if (isShuttingDown) return
    isShuttingDown = true
    emitWebEvent('shutdown', { signal, reason: 'process_exit' })
    try { cleanupActiveSocket(`shutdown-${signal}`) } catch {}
    try { if (sewaInterval) { clearInterval(sewaInterval); sewaInterval = null } } catch {}
    const exit = () => process.exit(0)
    Promise.resolve()
        .then(() => stopControlServer())
        .catch(() => {})
        .finally(() => {
            const t = setTimeout(exit, 1200)
            t.unref?.()
            exit()
        })
}

module.exports = {
    IbukunID,
    WA_WEB_VERSION,
    validateWAWebVersionCompatibility,
    normalizePhoneNumber,
    isValidRecipientJid,
    sanitizeSendOptions,
    unwrapMessageContainer,
    isSocketOpen,
    cleanupActiveSocket,
    getPairingState,
    getActiveSocket,
    getMetrics,
    getControlStatus,
    startControlServer,
    stopControlServer,
    shutdownBot,
    __setTestHooks,
    __resetPairingStateForTests
}

process.on('SIGTERM', () => shutdownBot('SIGTERM'))
process.on('SIGINT', () => shutdownBot('SIGINT'))

if (process.env.IBUKUN_CONTROL_TOKEN) {
    startControlServer().catch((err) => {
        console.error(color(`[CONTROL] Failed to start control API: ${err?.message || err}`, 'red'))
    })
}

if (process.env.IBUKUN_NO_AUTOSTART !== '1') {
    IbukunID().catch((err) => {
        console.error(color(`[FATAL] IbukunID uncaught error: ${err?.message || err}`, 'red'))
    })
}

process.on('uncaughtException', function (err) {
    metrics.errors++
    console.error('Uncaught exception:', err)
})

process.on('unhandledRejection', function (reason) {
    metrics.errors++
    console.error('Unhandled rejection:', reason)
})
