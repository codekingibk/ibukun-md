'use strict'
const http = require('http')
const fs = require('fs')
const path = require('path')
const express = require('express')
const { Server } = require('socket.io')

const defaultPaths = require('./lib/paths')
const { createAudit, RateLimiter, parseCookies, clientIp } = require('./lib/store')
const { AuthService, buildSessionCookie, buildClearCookie, safeEqualString } = require('./lib/auth')
const { ConfigService, getEnvStatus } = require('./lib/config')
const { BackupService } = require('./lib/backups')
const { AccessService } = require('./lib/access')
const { CommandCatalog } = require('./lib/catalog')
const { BotManager, normalizePhone } = require('./lib/bot-manager')

const JID_RE = /^[^@\s]+@(s\.whatsapp\.net|g\.us|lid|newsletter|broadcast)$/
const SEND_TEXT_MAX = 8000
const BROADCAST_MAX_TARGETS = 100
const DASHBOARD_VERSION = '2.0.0'

function httpError(statusCode, message) {
  return Object.assign(new Error(message), { statusCode })
}

function isValidRecipientJid(jid) {
  return typeof jid === 'string' && JID_RE.test(jid.trim())
}

function createDashboardServer(options = {}) {
  const p = { ...defaultPaths, ...(options.paths || {}) }
  if (options.dbDir) {
    p.DB_DIR = options.dbDir
    p.RUNTIME_CONFIG = path.join(options.dbDir, 'runtime_config.json')
  }
  if (options.dashboardDataDir) {
    p.DASH_DIR = options.dashboardDataDir
    p.AUTH_FILE = path.join(options.dashboardDataDir, 'auth.json')
    p.AUDIT_FILE = path.join(options.dashboardDataDir, 'audit.json')
  }
  if (options.backupDir) p.BACKUP_DIR = options.backupDir
  if (options.catalogPath) p.CATALOG_PATH = options.catalogPath
  if (options.publicDir) p.PUBLIC_DIR = options.publicDir

  const mock = options.mock !== undefined ? Boolean(options.mock) : process.env.IBUKUN_MOCK_BOT === '1'
  const configService = new ConfigService({ configPath: p.RUNTIME_CONFIG })
  const auth = new AuthService({
    authFile: p.AUTH_FILE,
    bootstrap: {
      username: process.env.IBUKUN_DASHBOARD_OWNER_USERNAME || '',
      password: process.env.IBUKUN_DASHBOARD_OWNER_PASSWORD || '',
      secret: process.env.IBUKUN_DASHBOARD_SESSION_SECRET || '',
    },
  })
  const audit = createAudit(p.AUDIT_FILE)
  const backups = new BackupService({
    backupDir: p.BACKUP_DIR,
    dbDir: p.DB_DIR,
    configPath: p.RUNTIME_CONFIG,
    maxBackups: options.maxBackups || 25,
  })
  const access = new AccessService({ dbDir: p.DB_DIR })
  const catalog = new CommandCatalog({ catalogPath: p.CATALOG_PATH })
  const manager = new BotManager({
    root: options.botRoot || p.ROOT,
    logLimit: Number(configService.get().dashboard?.logRetention) || 1200,
    mock,
  })
  const paths = p

  const loginLimiter = new RateLimiter({ windowMs: 5 * 60 * 1000, max: 10 })
  const setupLimiter = new RateLimiter({ windowMs: 10 * 60 * 1000, max: 10 })
  const actionLimiter = new RateLimiter({ windowMs: 60 * 1000, max: 120 })

  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', /^(1|true|yes)$/i.test(String(process.env.IBUKUN_TRUST_PROXY || '').trim()) ? 1 : false)

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ws: wss:; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'")
    if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store')
    next()
  })

  app.use(express.json({ limit: '64kb' }))

  // ------------------------------------------------------------ CSRF / origin
  function bearerToken(req) {
    const h = req.headers.authorization
    if (typeof h !== 'string' || !h.startsWith('Bearer ')) return ''
    return h.slice(7).trim()
  }
  function hasValidBearer(req) {
    const expected = process.env.DASHBOARD_API_TOKEN || ''
    const provided = bearerToken(req)
    return expected.length >= 16 && Boolean(provided) && safeEqualString(provided, expected)
  }
  app.use('/api', (req, res, next) => {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next()
    if (req.path.startsWith('/auth/login') || req.path.startsWith('/auth/setup')) {
      // Still origin-checked below; header requirement applies to all state changing calls.
    }
    if (hasValidBearer(req)) return next()
    const requestedWith = req.headers['x-requested-with']
    if (requestedWith !== 'ibukun-dashboard') {
      return res.status(403).json({ ok: false, error: 'Missing required X-Requested-With header' })
    }
    const origin = req.headers.origin
    if (origin) {
      const host = req.headers.host
      let originHost = ''
      try { originHost = new URL(origin).host } catch {}
      if (!originHost || originHost !== host) {
        return res.status(403).json({ ok: false, error: 'Cross-origin request blocked' })
      }
    }
    return next()
  })

  function requireAuth(req, res, next) {
    if (hasValidBearer(req)) {
      req.user = 'api-token'
      req.viaToken = true
      return next()
    }
    const session = auth.verifySessionCookie(req.headers.cookie)
    if (!session) return res.status(401).json({ ok: false, error: 'Authentication required' })
    req.user = session.sub
    return next()
  }

  function actor(req) {
    return req.user || 'anonymous'
  }

  function wrap(handler) {
    return (req, res, next) => {
      Promise.resolve()
        .then(() => handler(req, res, next))
        .catch((err) => next(err))
    }
  }

  // ------------------------------------------------------------- auth routes
  app.get('/api/auth/status', (req, res) => {
    const configured = auth.isConfigured()
    const session = configured ? auth.verifySessionCookie(req.headers.cookie) : null
    res.json({
      ok: true,
      configured,
      authenticated: Boolean(session),
      username: session?.sub || auth.record?.username || null,
      mock: manager.isMockMode(),
    })
  })

  app.post('/api/auth/setup', wrap(async (req, res) => {
    const ip = clientIp(req)
    const limit = setupLimiter.check(ip)
    if (!limit.allowed) {
      res.setHeader('Retry-After', Math.ceil(limit.retryAfterMs / 1000))
      throw httpError(429, 'Too many attempts. Try again later.')
    }
    if (auth.isConfigured()) throw httpError(409, 'Dashboard is already configured. Sign in instead.')
    const { username, password } = req.body || {}
    const result = auth.setup(username, password)
    const token = auth.issueToken(result.username)
    res.setHeader('Set-Cookie', buildSessionCookie(token, { secure: req.secure || req.headers['x-forwarded-proto'] === 'https' }))
    audit.append({ actor: result.username, action: 'auth.setup', detail: 'Dashboard owner account created', ip })
    res.status(201).json({ ok: true, username: result.username })
  }))

  app.post('/api/auth/login', wrap(async (req, res) => {
    const ip = clientIp(req)
    const limit = loginLimiter.check(ip)
    if (!limit.allowed) {
      res.setHeader('Retry-After', Math.ceil(limit.retryAfterMs / 1000))
      throw httpError(429, 'Too many login attempts. Try again later.')
    }
    const { username, password } = req.body || {}
    try {
      const result = auth.login(username, password)
      loginLimiter.reset(ip)
      const token = auth.issueToken(result.username)
      res.setHeader('Set-Cookie', buildSessionCookie(token, { secure: req.secure || req.headers['x-forwarded-proto'] === 'https' }))
      audit.append({ actor: result.username, action: 'auth.login', detail: 'Signed in', ip })
      res.json({ ok: true, username: result.username })
    } catch (err) {
      audit.append({ actor: String(username || 'unknown').slice(0, 64), action: 'auth.login_failed', detail: err.message, ip })
      throw err
    }
  }))

  app.post('/api/auth/logout', wrap(async (req, res) => {
    res.setHeader('Set-Cookie', buildClearCookie())
    if (req.headers.cookie) {
      const session = auth.verifySessionCookie(req.headers.cookie)
      if (session) audit.append({ actor: session.sub, action: 'auth.logout', detail: 'Signed out', ip: clientIp(req) })
    }
    res.json({ ok: true })
  }))

  app.post('/api/auth/password', requireAuth, wrap(async (req, res) => {
    if (req.viaToken) throw httpError(403, 'Password changes require a signed-in browser session')
    const { currentPassword, newPassword } = req.body || {}
    if (typeof newPassword !== 'string' || !newPassword) throw httpError(400, 'New password is required')
    auth.changePassword(currentPassword, newPassword)
    const token = auth.issueToken(auth.record.username)
    res.setHeader('Set-Cookie', buildSessionCookie(token, { secure: req.secure || req.headers['x-forwarded-proto'] === 'https' }))
    audit.append({ actor: actor(req), action: 'auth.password_changed', detail: 'Password updated, previous sessions revoked', ip: clientIp(req) })
    res.json({ ok: true })
  }))

  // Everything below requires authentication.
  app.use('/api', (req, res, next) => {
    if (req.path.startsWith('/auth/')) return next()
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next()
    const limit = actionLimiter.check(clientIp(req))
    if (!limit.allowed) return res.status(429).json({ ok: false, error: 'Too many requests, slow down.' })
    return next()
  })

  app.get('/api/profile', requireAuth, (req, res) => {
    res.json({
      ok: true,
      username: auth.record?.username || req.user,
      viaToken: Boolean(req.viaToken),
      configuredAt: auth.record?.createdAt || null,
      updatedAt: auth.record?.updatedAt || null,
      dashboardVersion: DASHBOARD_VERSION,
    })
  })

  app.get('/api/overview', requireAuth, wrap(async (req, res) => {
    const config = configService.get()
    const env = getEnvStatus()
    const backupList = backups.list()
    const catalogMeta = catalog.meta()
    const snapshot = manager.getSnapshot()
    res.json({
      ok: true,
      bot: snapshot,
      config: {
        botName: config.botName,
        prefix: config.prefix,
        ownerName: config.ownerName,
        ownerNumber: config.ownerNumber,
        publicMode: config.publicMode,
        autoRead: config.autoRead,
        autoReact: config.autoReact,
        timezone: config.timezone,
      },
      counts: {
        commands: catalogMeta.total,
        categories: catalogMeta.categories.length,
        backups: backupList.length,
        envConfigured: env.configuredCount,
        envTotal: env.totalCount,
      },
      system: {
        node: process.version,
        platform: process.platform,
        arch: process.arch,
        pid: process.pid,
        memoryRss: process.memoryUsage().rss,
        dashboardUptimeMs: Math.round(process.uptime() * 1000),
        mock: manager.isMockMode(),
        dashboardVersion: DASHBOARD_VERSION,
      },
      audit: audit.list(8),
    })
  }))

  // ------------------------------------------------------------ config routes
  app.get('/api/config', requireAuth, wrap(async (req, res) => {
    res.json({ ok: true, config: configService.get(), env: getEnvStatus() })
  }))

  app.patch('/api/config', requireAuth, wrap(async (req, res) => {
    const patch = req.body && typeof req.body === 'object' ? req.body.patch ?? req.body : null
    const result = configService.update(patch)
    if (!result.ok) {
      return res.status(400).json({ ok: false, error: 'Some settings are invalid', errors: result.errors })
    }
    manager.setLogLimit(result.config.dashboard.logRetention)
    audit.append({
      actor: actor(req),
      action: 'config.update',
      detail: `Updated: ${Object.keys(patch).join(', ').slice(0, 240)}`,
      ip: clientIp(req),
    })
    return res.json({ ok: true, config: result.config })
  }))

  app.get('/api/env', requireAuth, (req, res) => {
    res.json({ ok: true, env: getEnvStatus() })
  })

  // ----------------------------------------------------------- commands routes
  app.get('/api/commands', requireAuth, (req, res) => {
    const { q, category, flag, page, limit } = req.query
    res.json({ ok: true, ...catalog.search({ q, category, flag, page, limit }) })
  })

  app.get('/api/commands/meta', requireAuth, (req, res) => {
    res.json({ ok: true, ...catalog.meta() })
  })

  // ------------------------------------------------------------- access routes
  app.get('/api/access', requireAuth, (req, res) => {
    res.json({ ok: true, ...access.getAll() })
  })

  app.post('/api/access/rentals', requireAuth, wrap(async (req, res) => {
    const { id, duration, name } = req.body || {}
    const result = access.addRental({ id, duration, name })
    audit.append({ actor: actor(req), action: 'access.rental_add', detail: `${result.rental.id} (${result.rental.permanent ? 'PERMANENT' : new Date(result.rental.expiresAt).toISOString()})`, ip: clientIp(req) })
    res.status(201).json({ ok: true, ...result })
  }))

  app.delete('/api/access/rentals', requireAuth, wrap(async (req, res) => {
    const id = req.body?.id ?? req.query.id
    const result = access.removeRental(id)
    audit.append({ actor: actor(req), action: 'access.rental_remove', detail: String(id).slice(0, 120), ip: clientIp(req) })
    res.json({ ok: true, ...result })
  }))

  app.post('/api/access/:list', requireAuth, wrap(async (req, res) => {
    const { list } = req.params
    const input = req.body?.numbers ?? req.body?.number ?? req.body?.entries
    const result = access.add(list, input)
    audit.append({ actor: actor(req), action: 'access.add', detail: `${list}: +${result.added.length} (${result.added.slice(0, 3).join(', ')})`, ip: clientIp(req) })
    res.status(201).json({ ok: true, ...result })
  }))

  app.delete('/api/access/:list', requireAuth, wrap(async (req, res) => {
    const { list } = req.params
    const input = req.body?.numbers ?? req.body?.number ?? req.body?.entry ?? req.query.entry
    const result = access.remove(list, input)
    audit.append({ actor: actor(req), action: 'access.remove', detail: `${list}: -${result.removed.length} (${result.removed.slice(0, 3).join(', ')})`, ip: clientIp(req) })
    res.json({ ok: true, ...result })
  }))

  // ------------------------------------------------------------ backup routes
  app.get('/api/backups', requireAuth, (req, res) => {
    res.json({ ok: true, backups: backups.list(), maxBackups: backups.maxBackups })
  })

  app.post('/api/backups', requireAuth, wrap(async (req, res) => {
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 200) : ''
    const manifest = backups.create({ note, actor: actor(req) })
    audit.append({ actor: actor(req), action: 'backup.create', detail: `${manifest.id} (${manifest.files.length} files)`, ip: clientIp(req) })
    res.status(201).json({ ok: true, backup: manifest })
  }))

  app.post('/api/backups/:id/restore', requireAuth, wrap(async (req, res) => {
    const result = backups.restore(req.params.id, { actor: actor(req) })
    audit.append({ actor: actor(req), action: 'backup.restore', detail: `${req.params.id} (${result.restored.length} files)`, ip: clientIp(req) })
    res.json({ ok: true, ...result })
  }))

  app.delete('/api/backups/:id', requireAuth, wrap(async (req, res) => {
    backups.remove(req.params.id)
    audit.append({ actor: actor(req), action: 'backup.delete', detail: req.params.id, ip: clientIp(req) })
    res.json({ ok: true })
  }))

  // --------------------------------------------------------------- bot routes
  app.get('/api/bot/status', requireAuth, wrap(async (req, res) => {
    const snapshot = await manager.refreshStatus()
    res.json({ ok: true, bot: snapshot })
  }))

  app.post('/api/bot/start', requireAuth, wrap(async (req, res) => {
    const mode = req.body?.mode === 'qr' ? 'qr' : 'normal'
    const result = await manager.start({ mode })
    audit.append({ actor: actor(req), action: 'bot.start', detail: `${mode}${manager.isMockMode() ? ' (mock)' : ''}`, ip: clientIp(req) })
    res.status(202).json({ ok: true, ...result, bot: manager.getSnapshot() })
  }))

  async function beginPairing(options) {
    const snap = manager.getSnapshot()
    if (snap.connected) {
      throw httpError(409, 'The bot is already connected. Stop it before pairing a new device.')
    }
    // Re-requesting a code or QR replaces the current pairing attempt.
    if (snap.running || ['starting', 'pairing', 'disconnected', 'error'].includes(snap.status)) {
      await manager.stop()
    }
    return manager.start(options)
  }

  app.post('/api/bot/pair', requireAuth, wrap(async (req, res) => {
    const { method, phone } = req.body || {}
    if (method === 'qr') {
      const result = await beginPairing({ mode: 'qr' })
      audit.append({ actor: actor(req), action: 'bot.pair_qr', detail: 'QR pairing started', ip: clientIp(req) })
      return res.status(202).json({ ok: true, ...result, bot: manager.getSnapshot() })
    }
    const digits = normalizePhone(phone)
    if (!/^[0-9]{10,15}$/.test(digits)) throw httpError(400, 'Enter a valid WhatsApp number with country code (10-15 digits, no + or spaces)')
    const result = await beginPairing({ mode: 'code', phone: digits })
    audit.append({ actor: actor(req), action: 'bot.pair_code', detail: `Pairing code requested for ${digits}`, ip: clientIp(req) })
    return res.status(202).json({ ok: true, ...result, bot: manager.getSnapshot() })
  }))

  app.post('/api/bot/stop', requireAuth, wrap(async (req, res) => {
    const result = await manager.stop()
    audit.append({ actor: actor(req), action: 'bot.stop', detail: 'Bot stopped', ip: clientIp(req) })
    res.json({ ok: true, ...result, bot: manager.getSnapshot() })
  }))

  app.post('/api/bot/restart', requireAuth, wrap(async (req, res) => {
    const result = await manager.restart()
    audit.append({ actor: actor(req), action: 'bot.restart', detail: 'Bot restarted', ip: clientIp(req) })
    res.json({ ok: true, ...result, bot: manager.getSnapshot() })
  }))

  app.post('/api/bot/mock/complete', requireAuth, wrap(async (req, res) => {
    const bot = await manager.mockCompletePairing()
    audit.append({ actor: actor(req), action: 'bot.mock_complete', detail: 'Mock pairing completed', ip: clientIp(req) })
    res.json({ ok: true, bot })
  }))

  app.post('/api/bot/mock/unlink', requireAuth, wrap(async (req, res) => {
    const bot = await manager.mockUnlink()
    audit.append({ actor: actor(req), action: 'bot.mock_unlink', detail: 'Mock session unlinked', ip: clientIp(req) })
    res.json({ ok: true, bot })
  }))

  app.get('/api/bot/groups', requireAuth, wrap(async (req, res) => {
    const data = await manager.getGroups()
    res.json({ ok: true, groups: Array.isArray(data.groups) ? data.groups : [] })
  }))

  app.post('/api/bot/send', requireAuth, wrap(async (req, res) => {
    const jid = typeof req.body?.jid === 'string' ? req.body.jid.trim() : ''
    const text = typeof req.body?.text === 'string' ? req.body.text : ''
    if (!isValidRecipientJid(jid)) throw httpError(400, 'Recipient JID must look like 628xxx@s.whatsapp.net or 1203xxx@g.us')
    if (!text.trim() || text.length > SEND_TEXT_MAX) throw httpError(400, `Message text must be 1-${SEND_TEXT_MAX} characters`)
    const data = await manager.sendMessage(jid, text)
    audit.append({ actor: actor(req), action: 'bot.send', detail: `To ${jid} (${text.length} chars)`, ip: clientIp(req) })
    res.json({ ok: true, ...data })
  }))

  app.post('/api/bot/broadcast', requireAuth, wrap(async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text : ''
    if (!text.trim() || text.length > SEND_TEXT_MAX) throw httpError(400, `Message text must be 1-${SEND_TEXT_MAX} characters`)
    let targets = req.body?.targets
    if (targets === 'groups') {
      targets = 'groups'
    } else if (typeof targets === 'string') {
      targets = targets.split(/[\s,;]+/).map((t) => t.trim()).filter(Boolean)
    }
    if (targets !== 'groups') {
      if (!Array.isArray(targets) || !targets.length) throw httpError(400, 'Provide targets as a list of JIDs/numbers or "groups"')
      const cleaned = []
      for (const raw of targets) {
        let t = String(raw ?? '').trim()
        if (!t) continue
        if (/^[0-9]{8,16}$/.test(t)) t = `${t}@s.whatsapp.net`
        cleaned.push(t)
      }
      const unique = [...new Set(cleaned)]
      if (!unique.length || unique.length > BROADCAST_MAX_TARGETS) throw httpError(400, `Broadcast supports 1-${BROADCAST_MAX_TARGETS} targets`)
      const invalid = unique.filter((j) => !isValidRecipientJid(j))
      if (invalid.length) throw httpError(400, `Invalid target(s): ${invalid.slice(0, 5).join(', ')}`)
      targets = unique
    }
    const rawDelay = req.body?.delayMs
    const delayMs = rawDelay === undefined ? 1200 : Number(rawDelay)
    if (!Number.isFinite(delayMs) || delayMs < 300 || delayMs > 5000) throw httpError(400, 'Delay must be between 300 and 5000 ms')
    const data = await manager.broadcast({ text, targets, delayMs: Math.round(delayMs) })
    audit.append({
      actor: actor(req),
      action: 'bot.broadcast',
      detail: `${Array.isArray(targets) ? targets.length + ' target(s)' : 'all groups'} — ${data.sent ?? 0} sent, ${data.failed ?? 0} failed`,
      ip: clientIp(req),
    })
    res.json({ ok: true, ...data })
  }))

  // --------------------------------------------------------------- logs routes
  app.get('/api/logs', requireAuth, (req, res) => {
    const { level, q, limit, sinceId } = req.query
    res.json({ ok: true, logs: manager.getLogs({ level, q, limit, sinceId: sinceId ? Number(sinceId) : 0 }) })
  })

  app.delete('/api/logs', requireAuth, wrap(async (req, res) => {
    manager.clearLogs()
    audit.append({ actor: actor(req), action: 'logs.clear', detail: 'Live log buffer cleared', ip: clientIp(req) })
    res.json({ ok: true })
  }))

  // -------------------------------------------------------------- audit routes
  app.get('/api/audit', requireAuth, (req, res) => {
    const limit = Math.max(1, Math.min(500, Number(req.query.limit) || 100))
    res.json({ ok: true, entries: audit.list(limit) })
  })

  app.delete('/api/audit', requireAuth, wrap(async (req, res) => {
    audit.clear()
    audit.append({ actor: actor(req), action: 'audit.clear', detail: 'Audit log cleared', ip: clientIp(req) })
    res.json({ ok: true })
  }))

  // ------------------------------------------------------------------- static
  if (fs.existsSync(p.PUBLIC_DIR)) {
    app.use(express.static(p.PUBLIC_DIR, {
      index: 'index.html',
      etag: true,
      setHeaders(res, filePath) {
        if (filePath.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache')
      },
    }))
  }
  app.get(/^\/(?!api\/|socket\.io\/).*/, (req, res, next) => {
    const indexFile = path.join(p.PUBLIC_DIR, 'index.html')
    if (!fs.existsSync(indexFile)) return next()
    res.setHeader('Cache-Control', 'no-cache')
    return res.sendFile(indexFile)
  })

  app.use('/api', (req, res) => {
    res.status(404).json({ ok: false, error: 'API route not found' })
  })

  // ---------------------------------------------------------- error handling
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ ok: false, error: 'Request body too large' })
    }
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ ok: false, error: 'Invalid JSON body' })
    }
    const status = Number(err?.statusCode) >= 400 && Number(err?.statusCode) < 600 ? Number(err.statusCode) : 500
    if (status >= 500) {
      console.error('[DASHBOARD] Request error:', err?.stack || err)
    }
    if (res.headersSent) return res.end()
    return res.status(status).json({ ok: false, error: status >= 500 ? 'Internal server error' : (err?.message || 'Request failed') })
  })

  const server = http.createServer(app)
  const io = new Server(server, {
    serveClient: true,
    path: '/socket.io',
    maxHttpBufferSize: 1e5,
    cors: false,
  })

  io.use((socket, next) => {
    const session = auth.verifySessionCookie(socket.handshake.headers.cookie || '')
    if (!session) return next(new Error('unauthorized'))
    socket.data.user = session.sub
    return next()
  })

  io.on('connection', (socket) => {
    socket.emit('bot:state', manager.getSnapshot())
    socket.emit('logs:snapshot', manager.getLogs({ limit: 200 }))
    socket.emit('stats', { connectedClients: io.engine.clientsCount })
  })

  const onState = (snapshot) => io.emit('bot:state', snapshot)
  const onLog = (entry) => io.emit('log', entry)
  const onEvent = (evt) => io.emit('bot:event', evt)
  const onConnect = () => io.emit('stats', { connectedClients: io.engine.clientsCount })
  const onDisconnect = () => io.emit('stats', { connectedClients: io.engine.clientsCount })
  manager.on('state', onState)
  manager.on('log', onLog)
  manager.on('event', onEvent)
  io.on('connection', (socket) => {
    socket.on('disconnect', onDisconnect)
  })
  io.engine.on('connection', onConnect)

  function listen(port = 0, host = '127.0.0.1') {
    return new Promise((resolve, reject) => {
      const onError = (err) => reject(err)
      server.once('error', onError)
      server.listen(port, host, () => {
        server.off('error', onError)
        const addr = server.address()
        resolve({ port: typeof addr === 'object' && addr ? addr.port : port, host })
      })
    })
  }

  async function stop() {
    manager.removeListener('state', onState)
    manager.removeListener('log', onLog)
    manager.removeListener('event', onEvent)
    try { await manager.stop() } catch {}
    await new Promise((resolve) => io.close(() => resolve()))
    if (server.listening) await new Promise((resolve) => server.close(() => resolve()))
  }

  return {
    app,
    server,
    io,
    manager,
    auth,
    audit,
    configService,
    backups,
    access,
    catalog,
    paths,
    listen,
    stop,
  }
}

async function main() {
  const port = Number(process.env.IBUKUN_DASHBOARD_PORT || process.env.PORT || 3000)
  const host = process.env.IBUKUN_DASHBOARD_HOST || '127.0.0.1'
  const dash = createDashboardServer()
  const { port: actualPort } = await dash.listen(port, host)
  const shownHost = host === '0.0.0.0' || host === '::' ? 'localhost' : host
  console.log(`IBUKUN MD dashboard listening on http://${shownHost}:${actualPort}`)
  if (dash.manager.isMockMode()) console.log('Mock bot mode is ON (IBUKUN_MOCK_BOT=1) — no real WhatsApp connection will be made.')
  if (process.env.IBUKUN_AUTOSTART_BOT === '1') {
    try { await dash.manager.start({ mode: 'normal' }) } catch (err) { console.error('Bot autostart failed:', err?.message || err) }
  }
  let stopping = false
  const shutdown = async (signal) => {
    if (stopping) return
    stopping = true
    console.log(`\nDashboard shutting down (${signal})...`)
    try { await dash.stop() } catch {}
    process.exit(0)
  }
  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Failed to start dashboard:', err?.message || err)
    process.exit(1)
  })
}

module.exports = { createDashboardServer, isValidRecipientJid, DASHBOARD_VERSION, JID_RE, SEND_TEXT_MAX, BROADCAST_MAX_TARGETS }
