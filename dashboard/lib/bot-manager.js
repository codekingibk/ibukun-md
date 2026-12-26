'use strict'
const fs = require('fs')
const path = require('path')
const { spawn } = require('child_process')
const { EventEmitter } = require('events')
const crypto = require('crypto')

const EVENT_MARKER = '@@IBUKUN_EVENT@@'
const ANSI_RE = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*(?:\x07|\x1b\\)/g
const MAX_LOG_TEXT = 4000

let QRCode = null
try { QRCode = require('qrcode') } catch {}

function stripAnsi(text) {
  return String(text ?? '').replace(ANSI_RE, '').replace(/\r/g, '')
}

function classifyLine(text) {
  if (/\[ERROR\]|\[FATAL\]|\berror\b|uncaught|exception/i.test(text)) return 'error'
  if (/\[WARN\]|\bwarning\b|failed|retry|closed/i.test(text)) return 'warn'
  if (/\[SUCCESS\]|connected|pairing code|ready/i.test(text)) return 'success'
  if (/\[DEBUG\]/i.test(text)) return 'debug'
  return 'info'
}

function formatPairingCode(raw) {
  const clean = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  const groups = clean.match(/.{1,4}/g)
  return groups ? groups.join('-') : ''
}

function normalizePhone(raw) {
  return String(raw ?? '').replace(/\D/g, '')
}

class BotManager extends EventEmitter {
  constructor({ root, logLimit = 1200, mock = false, qr } = {}) {
    super()
    this.root = root
    this.logLimit = Math.max(100, Math.min(5000, Number(logLimit) || 1200))
    this.mock = Boolean(mock)
    this.qrLib = qr || QRCode
    this.controlToken = crypto.randomBytes(24).toString('hex')
    this.child = null
    this.status = 'stopped'
    this.stage = 'IDLE'
    this.lastError = null
    this.startedAt = null
    this.launchOptions = { mode: 'normal', phone: '' }
    this.pairing = this.emptyPairing()
    this.user = null
    this.publicMode = true
    this.controlPort = null
    this.liveStatus = null
    this.metrics = this.emptyMetrics()
    this.logs = []
    this.logSeq = 0
    this.recentCommands = []
    this.pollTimer = null
    this.mockTimers = new Set()
    this.mockLinked = false
    this.mockGroups = [
      { id: '120363000000000001@g.us', subject: 'IBUKUN MD Community', size: 248, announce: false, restrict: false },
      { id: '120363000000000002@g.us', subject: 'Control Room Testers', size: 37, announce: true, restrict: false },
      { id: '120363000000000003@g.us', subject: 'Rental Group Demo', size: 12, announce: false, restrict: true },
    ]
    this.shuttingDown = false
  }

  emptyPairing() {
    return { method: null, phone: null, code: null, codeRaw: null, expiresAt: null, qr: null, qrDataUrl: null, linked: false, error: null }
  }

  emptyMetrics() {
    return {
      startedAt: null,
      messagesReceived: 0,
      commandsDetected: 0,
      messagesSent: 0,
      broadcastsSent: 0,
      errors: 0,
      uptimeMs: 0,
    }
  }

  isMockMode() { return this.mock }

  setMock(enabled) {
    if (this.child) throw Object.assign(new Error('Stop the bot before changing mock mode'), { statusCode: 409 })
    this.mock = Boolean(enabled)
  }

  setLogLimit(limit) {
    const n = Number(limit)
    if (!Number.isInteger(n) || n < 100 || n > 5000) return
    this.logLimit = n
    if (this.logs.length > n) this.logs.splice(0, this.logs.length - n)
  }

  log(level, text, meta = {}) {
    const entry = {
      id: ++this.logSeq,
      ts: Date.now(),
      level,
      source: meta.source || 'bot',
      text: stripAnsi(text).slice(0, MAX_LOG_TEXT),
    }
    this.logs.push(entry)
    if (this.logs.length > this.logLimit) this.logs.splice(0, this.logs.length - this.logLimit)
    this.emit('log', entry)
    return entry
  }

  getLogs({ level = '', q = '', limit = 200, sinceId = 0 } = {}) {
    const lim = Math.max(1, Math.min(1000, Number(limit) || 200))
    const query = String(q || '').trim().toLowerCase()
    const lvl = String(level || '').trim().toLowerCase()
    let list = this.logs
    if (sinceId) list = list.filter((l) => l.id > Number(sinceId))
    if (lvl) list = list.filter((l) => l.level === lvl)
    if (query) list = list.filter((l) => l.text.toLowerCase().includes(query))
    return list.slice(-lim)
  }

  clearLogs() {
    this.logs = []
    return { cleared: true }
  }

  getSnapshot() {
    const running = Boolean(this.child) || (this.mock && ['starting', 'pairing', 'connected', 'disconnected'].includes(this.status))
    return {
      mode: this.mock ? 'mock' : 'real',
      mock: this.mock,
      running,
      status: this.status,
      stage: this.stage,
      connected: this.status === 'connected',
      pid: this.child?.pid || null,
      root: this.root,
      startedAt: this.startedAt,
      uptimeMs: this.startedAt ? Date.now() - this.startedAt : 0,
      lastError: this.lastError,
      pairing: { ...this.pairing },
      user: this.user,
      publicMode: this.publicMode,
      controlPort: this.controlPort,
      metrics: { ...this.metrics },
      recentCommands: this.recentCommands.slice(-12),
      logCount: this.logs.length,
      live: this.liveStatus,
    }
  }

  emitState() {
    this.emit('state', this.getSnapshot())
  }

  setPairingQr(raw) {
    this.pairing.qr = raw
    if (!this.qrLib) {
      this.pairing.qrDataUrl = null
      return Promise.resolve()
    }
    return this.qrLib.toDataURL(raw, { errorCorrectionLevel: 'M', margin: 1, width: 320, color: { dark: '#0b1220', light: '#f8fafc' } })
      .then((url) => { this.pairing.qrDataUrl = url })
      .catch(() => { this.pairing.qrDataUrl = null })
  }

  validatePairingPhone(phone) {
    const digits = normalizePhone(phone)
    if (!/^[0-9]{10,15}$/.test(digits)) {
      throw Object.assign(new Error('Enter a valid WhatsApp number with country code (10-15 digits, no + or spaces)'), { statusCode: 400 })
    }
    return digits
  }

  buildSpawnEnv(extra = {}) {
    const env = { ...process.env }
    delete env.IBUKUN_MOCK_BOT
    delete env.IBUKUN_NO_AUTOSTART
    env.IBUKUN_CONTROL_TOKEN = this.controlToken
    env.IBUKUN_CONTROL_PORT = '0'
    env.IBUKUN_WEB_EVENT = '1'
    delete env.PAIRING_NUMBER
    delete env.IBUKUN_PAIR_MODE
    for (const [k, v] of Object.entries(extra)) {
      if (v === undefined || v === null) delete env[k]
      else env[k] = String(v)
    }
    return env
  }

  async start({ mode = 'normal', phone = '' } = {}) {
    if (this.child) throw Object.assign(new Error('Bot is already running'), { statusCode: 409 })
    if (this.mock && ['starting', 'pairing'].includes(this.status)) {
      throw Object.assign(new Error('Mock bot is already starting'), { statusCode: 409 })
    }
    let digits = ''
    let launchMode = mode
    if (mode === 'code') digits = this.validatePairingPhone(phone)
    else if (mode === 'qr') launchMode = 'qr'
    else launchMode = 'normal'

    this.launchOptions = { mode: launchMode, phone: digits }
    this.pairing = this.emptyPairing()
    this.lastError = null
    this.liveStatus = null
    this.controlPort = null
    this.metrics = this.emptyMetrics()
    this.metrics.startedAt = Date.now()
    this.startedAt = Date.now()
    this.status = 'starting'
    this.stage = 'STARTING'
    this.emitState()

    if (this.mock) return this.startMock(launchMode, digits)
    return this.startReal(launchMode, digits)
  }

  startReal(mode, digits) {
    const args = ['index.js', '--web-events']
    const extraEnv = {}
    if (mode === 'code') {
      args.push('--pairing-code')
      extraEnv.PAIRING_NUMBER = digits
      this.pairing.method = 'code'
      this.pairing.phone = digits
    } else if (mode === 'qr') {
      args.push('--qr')
      extraEnv.IBUKUN_PAIR_MODE = 'qr'
      this.pairing.method = 'qr'
    } else {
      // Normal start can still yield a QR code when no session is registered yet.
      this.pairing.method = 'qr'
    }
    this.stage = mode === 'normal' ? 'BOOTING' : 'REQUESTING'
    this.emitState()

    const child = spawn(process.execPath, args, {
      cwd: this.root,
      env: this.buildSpawnEnv(extraEnv),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    this.child = child
    this.log('info', `Spawned bot process (pid ${child.pid}, mode ${mode}${digits ? `, phone ${digits}` : ''})`, { source: 'dashboard' })

    let stdoutBuf = ''
    let stderrBuf = ''
    child.stdout.on('data', (chunk) => {
      stdoutBuf += chunk.toString('utf8')
      const lines = stdoutBuf.split(/\r?\n/)
      stdoutBuf = lines.pop() || ''
      for (const line of lines) this.handleOutputLine(line)
    })
    child.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8')
      const lines = stderrBuf.split(/\r?\n/)
      stderrBuf = lines.pop() || ''
      for (const line of lines) this.handleOutputLine(line, true)
    })
    child.on('error', (err) => {
      this.lastError = `Failed to spawn bot: ${err?.message || err}`
      this.log('error', this.lastError, { source: 'dashboard' })
      this.status = 'error'
      this.stage = 'SPAWN_ERROR'
      this.child = null
      this.stopPolling()
      this.emitState()
    })
    child.on('exit', (code, signal) => {
      if (this.child === child) this.child = null
      this.stopPolling()
      if (stdoutBuf.trim()) this.handleOutputLine(stdoutBuf)
      if (stderrBuf.trim()) this.handleOutputLine(stderrBuf, true)
      stdoutBuf = ''
      stderrBuf = ''
      const wasStopping = this.shuttingDown || signal === 'SIGTERM' || signal === 'SIGINT'
      this.log(wasStopping ? 'info' : 'warn', `Bot process exited (code ${code ?? 'null'}, signal ${signal ?? 'none'})`, { source: 'dashboard' })
      if (wasStopping) {
        this.status = 'stopped'
        this.stage = 'STOPPED'
      } else if (this.status !== 'error') {
        this.status = code === 0 ? 'stopped' : 'error'
        this.stage = code === 0 ? 'STOPPED' : 'EXITED'
        if (code !== 0 && !this.lastError) this.lastError = `Bot process exited unexpectedly (code ${code ?? 'unknown'})`
      }
      this.controlPort = null
      this.liveStatus = null
      this.startedAt = null
      this.emitState()
    })
    return { ok: true, pid: child.pid, mode }
  }

  handleOutputLine(rawLine, isStderr = false) {
    const line = stripAnsi(rawLine)
    if (!line.trim()) return
    const markerIdx = line.indexOf(EVENT_MARKER)
    if (markerIdx !== -1) {
      const payloadText = line.slice(markerIdx + EVENT_MARKER.length).trim()
      try {
        const evt = JSON.parse(payloadText)
        this.handleEvent(evt)
      } catch {
        this.log('warn', `Unparseable bot event: ${payloadText.slice(0, 200)}`, { source: 'bot' })
      }
      const prefix = line.slice(0, markerIdx).trim()
      if (prefix) this.log(classifyLine(prefix), prefix)
      return
    }
    this.log(isStderr ? 'warn' : classifyLine(line), line)
  }

  handleEvent(evt) {
    if (!evt || typeof evt !== 'object') return
    const type = evt.type
    this.emit('event', evt)
    switch (type) {
      case 'control_ready':
        this.controlPort = Number(evt.port) || null
        if (this.stage === 'BOOTING' || this.stage === 'STARTING') this.stage = 'WAITING_FOR_WHATSAPP'
        this.startPolling()
        break
      case 'pairing_phone':
        if (evt.phone) this.pairing.phone = evt.phone
        break
      case 'pairing_code':
        this.pairing.method = 'code'
        this.pairing.codeRaw = evt.code || null
        this.pairing.code = evt.formattedCode || formatPairingCode(evt.code)
        this.pairing.phone = evt.phone || this.pairing.phone
        this.pairing.expiresAt = Number(evt.expiresAt) || (Date.now() + (Number(evt.expiresInMs) || 120000))
        this.pairing.error = null
        this.status = 'pairing'
        this.stage = 'CODE_DISPLAYED'
        this.emitState()
        return
      case 'qr':
        this.pairing.method = 'qr'
        this.pairing.error = null
        this.status = 'pairing'
        this.stage = 'QR_DISPLAYED'
        this.emitState()
        this.setPairingQr(evt.qr).then(() => this.emitState())
        return
      case 'pairing_failed':
        this.pairing.error = String(evt.reason || 'Pairing failed')
        this.stage = 'PAIRING_FAILED'
        if (this.status === 'starting' || this.status === 'pairing') this.status = 'error'
        this.lastError = this.pairing.error
        break
      case 'device_linked':
        this.pairing.linked = true
        this.stage = 'DEVICE_LINKED'
        break
      case 'connected':
        this.status = 'connected'
        this.stage = 'CONNECTED'
        this.user = {
          id: evt.id || null,
          name: evt.name || null,
          phone: evt.phone || null,
        }
        if (typeof evt.publicMode === 'boolean') this.publicMode = evt.publicMode
        this.pairing = this.emptyPairing()
        this.lastError = null
        this.startedAt = this.startedAt || Date.now()
        this.emitState()
        return
      case 'disconnected':
        this.status = 'disconnected'
        this.stage = 'DISCONNECTED'
        this.user = null
        this.lastError = evt.reason ? `Disconnected: ${evt.reason}` : 'Disconnected from WhatsApp'
        break
      case 'reconnect':
        this.status = 'starting'
        this.stage = 'RECONNECTING'
        break
      case 'command':
        this.recentCommands.push({ command: evt.command || '', chatType: evt.chatType || '', ts: evt.ts || Date.now() })
        if (this.recentCommands.length > 20) this.recentCommands.shift()
        break
      case 'shutdown':
        this.status = 'stopped'
        this.stage = 'STOPPED'
        break
      case 'broadcast_complete':
        break
      default:
        break
    }
    this.emitState()
  }

  startPolling() {
    this.stopPolling()
    if (this.mock || !this.controlPort) return
    const poll = async () => {
      if (!this.controlPort || !this.child) return
      try {
        const { data } = await this.controlRequest('GET', '/status', null, { timeoutMs: 4000 })
        if (data && data.ok) {
          this.liveStatus = data
          if (data.metrics) this.metrics = { ...this.metrics, ...data.metrics }
          if (typeof data.publicMode === 'boolean') this.publicMode = data.publicMode
          if (data.connected && data.user) this.user = data.user
          if (data.connected && this.status !== 'connected') {
            this.status = 'connected'
            this.stage = 'CONNECTED'
            this.pairing = this.emptyPairing()
          }
          if (data.connectionStage && ['CODE_DISPLAYED', 'QR_DISPLAYED', 'CONNECTED', 'DISCONNECTED', 'PAIRING_FAILED'].includes(data.connectionStage)) {
            this.stage = data.connectionStage
          }
          this.emitState()
        }
      } catch {
        // Bot may still be booting; polling failures are non-fatal.
      }
    }
    poll()
    this.pollTimer = setInterval(poll, 5000)
    if (this.pollTimer.unref) this.pollTimer.unref()
  }

  stopPolling() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer)
      this.pollTimer = null
    }
  }

  async stop({ clearPairing = true } = {}) {
    this.shuttingDown = true
    this.stopPolling()
    try {
      if (this.mock) {
        for (const t of this.mockTimers) clearTimeout(t)
        this.mockTimers.clear()
        this.status = 'stopped'
        this.stage = 'STOPPED'
        this.startedAt = null
        this.user = null
        this.controlPort = null
        this.lastError = null
        if (clearPairing) this.pairing = this.emptyPairing()
        this.log('info', 'Mock bot stopped', { source: 'dashboard' })
        this.emitState()
        return { ok: true }
      }
      const child = this.child
      if (!child) {
        this.status = 'stopped'
        this.stage = 'STOPPED'
        this.emitState()
        return { ok: true, alreadyStopped: true }
      }
      this.status = 'stopping'
      this.emitState()
      await new Promise((resolve) => {
        let done = false
        const finish = () => {
          if (done) return
          done = true
          clearTimeout(killTimer)
          clearTimeout(giveUp)
          resolve()
        }
        child.once('exit', finish)
        try { child.kill('SIGTERM') } catch { finish() }
        const killTimer = setTimeout(() => {
          try { child.kill('SIGKILL') } catch {}
          setTimeout(finish, 400)
        }, 5000)
        if (killTimer.unref) killTimer.unref()
        const giveUp = setTimeout(finish, 8000)
        if (giveUp.unref) giveUp.unref()
      })
      if (this.child === child) this.child = null
      this.status = 'stopped'
      this.stage = 'STOPPED'
      this.startedAt = null
      this.user = null
      this.controlPort = null
      if (clearPairing) this.pairing = this.emptyPairing()
      this.emitState()
      return { ok: true }
    } finally {
      this.shuttingDown = false
    }
  }

  async restart() {
    const opts = { ...this.launchOptions }
    await this.stop()
    if (this.mock) {
      // Restart returns to the last requested pairing mode when one was used.
      return this.start(opts.mode === 'code' ? { mode: 'normal' } : { mode: opts.mode === 'qr' ? 'qr' : 'normal' })
    }
    if (opts.mode === 'code') return this.start({ mode: 'code', phone: opts.phone })
    return this.start({ mode: opts.mode === 'qr' ? 'qr' : 'normal' })
  }

  // ---------------------------------------------------------------- mock mode

  startMock(mode, digits) {
    const finish = (fn, ms) => {
      const t = setTimeout(() => { this.mockTimers.delete(t); fn() }, ms)
      if (t.unref) t.unref()
      this.mockTimers.add(t)
    }
    if (mode === 'normal' && this.mockLinked) {
      finish(() => {
        this.controlPort = 47821
        this.liveStatus = { connected: true }
        this.status = 'connected'
        this.stage = 'CONNECTED'
        this.user = { id: '6280000000000:12@s.whatsapp.net', name: 'IBUKUN Demo', phone: '6280000000000' }
        this.metrics = { ...this.metrics, startedAt: this.startedAt, uptimeMs: Date.now() - this.startedAt }
        this.log('success', '[CONNECTION] Mock bot connected as IBUKUN Demo (6280000000000)', { source: 'bot' })
        this.emitState()
      }, 700)
      this.log('info', 'Starting mock bot (already paired demo session)', { source: 'dashboard' })
      return Promise.resolve({ ok: true, mode: 'mock' })
    }
    this.controlPort = 47821
    if (mode === 'code') {
      this.pairing.method = 'code'
      this.pairing.phone = digits
      this.status = 'pairing'
      this.stage = 'REQUESTING'
      this.log('info', `Requesting mock pairing code for ${digits}`, { source: 'bot' })
      finish(() => {
        const raw = 'IBUKUNMD'
        this.pairing.codeRaw = raw
        this.pairing.code = formatPairingCode(raw)
        this.pairing.expiresAt = Date.now() + 120000
        this.status = 'pairing'
        this.stage = 'CODE_DISPLAYED'
        this.log('info', `Mock pairing code issued: ${this.pairing.code}`, { source: 'bot' })
        this.emitState()
      }, 700)
      return Promise.resolve({ ok: true, mode: 'mock' })
    }
    // normal (fresh mock) or qr
    this.pairing.method = 'qr'
    this.status = 'pairing'
    this.stage = 'QR_DISPLAYED'
    const qrString = `2@MOCK-IBUKUN-MD-${Date.now().toString(36)},${crypto.randomBytes(12).toString('hex')},1`
    this.log('info', 'Mock QR code generated; scan to link the demo device', { source: 'bot' })
    return this.setPairingQr(qrString).then(() => {
      this.emitState()
      return { ok: true, mode: 'mock' }
    })
  }

  async mockCompletePairing() {
    if (!this.mock) throw Object.assign(new Error('Mock controls are only available in mock mode'), { statusCode: 400 })
    if (!['pairing', 'starting', 'error'].includes(this.status)) {
      throw Object.assign(new Error('Mock bot is not waiting for pairing'), { statusCode: 409 })
    }
    this.mockLinked = true
    this.controlPort = 47821
    this.liveStatus = { connected: true }
    this.status = 'connected'
    this.stage = 'CONNECTED'
    this.pairing = this.emptyPairing()
    this.user = { id: '6280000000000:12@s.whatsapp.net', name: 'IBUKUN Demo', phone: '6280000000000' }
    this.lastError = null
    this.startedAt = this.startedAt || Date.now()
    this.log('success', '[CONNECTION] Mock device linked — connected as IBUKUN Demo (6280000000000)', { source: 'bot' })
    this.emitState()
    return this.getSnapshot()
  }

  async mockUnlink() {
    if (!this.mock) throw Object.assign(new Error('Mock controls are only available in mock mode'), { statusCode: 400 })
    this.mockLinked = false
    await this.stop()
    this.log('info', 'Mock session unlinked', { source: 'dashboard' })
    this.emitState()
    return this.getSnapshot()
  }

  // ------------------------------------------------------------- control API

  async controlRequest(method, endpoint, body = null, { timeoutMs = 20000 } = {}) {
    if (this.mock) return this.mockControl(method, endpoint, body)
    if (!this.controlPort) throw Object.assign(new Error('Bot control API is not ready yet'), { statusCode: 503 })
    if (!this.child) throw Object.assign(new Error('Bot is not running'), { statusCode: 503 })
    const url = `http://127.0.0.1:${this.controlPort}${endpoint}`
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const res = await fetch(url, {
        method,
        headers: {
          'x-ibukun-token': this.controlToken,
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      })
      const text = await res.text()
      let data = null
      try { data = text ? JSON.parse(text) : null } catch { data = { ok: false, error: text.slice(0, 200) } }
      if (!res.ok) {
        const err = new Error(data?.error || `Bot control request failed (${res.status})`)
        err.statusCode = res.status >= 500 ? 502 : res.status
        err.upstreamStatus = res.status
        throw err
      }
      return { status: res.status, data }
    } catch (err) {
      if (err.name === 'AbortError') throw Object.assign(new Error('Bot control request timed out'), { statusCode: 504 })
      throw err
    } finally {
      clearTimeout(timer)
    }
  }

  mockControl(method, endpoint, body) {
    const now = Date.now()
    if (endpoint === '/status' && method === 'GET') {
      return Promise.resolve({
        status: 200,
        data: {
          ok: true,
          startedAt: this.startedAt,
          uptimeMs: this.startedAt ? now - this.startedAt : 0,
          connectionStage: this.stage,
          connected: this.status === 'connected',
          socketOpen: this.status === 'connected',
          publicMode: this.publicMode,
          pairing: { ...this.pairing },
          user: this.user,
          metrics: { ...this.metrics, uptimeMs: this.startedAt ? now - this.startedAt : 0 },
          session: { registered: this.mockLinked, authDir: './sessions' },
          pid: 0,
          node: process.version,
        },
      })
    }
    if (this.status !== 'connected') {
      return Promise.reject(Object.assign(new Error('Bot is not connected yet'), { statusCode: 503 }))
    }
    if (endpoint === '/groups' && method === 'GET') {
      return Promise.resolve({ status: 200, data: { ok: true, groups: this.mockGroups } })
    }
    if (endpoint === '/send' && method === 'POST') {
      this.metrics.messagesSent += 1
      this.log('info', `[MOCK] Message sent to ${body.jid} (${String(body.text || '').length} chars)`, { source: 'bot' })
      this.emitState()
      return Promise.resolve({ status: 200, data: { ok: true, id: `MOCK-${crypto.randomBytes(4).toString('hex')}`, jid: body.jid } })
    }
    if (endpoint === '/broadcast' && method === 'POST') {
      let targets = body.targets
      if (targets === 'groups') targets = this.mockGroups.map((g) => g.id)
      const results = []
      let sent = 0
      let failed = 0
      for (const jid of targets) {
        const ok = /^[0-9]+@(s\.whatsapp\.net|g\.us|newsletter)$/.test(jid)
        if (ok) { sent++; results.push({ jid, ok: true, id: `MOCK-${crypto.randomBytes(3).toString('hex')}` }) }
        else { failed++; results.push({ jid, ok: false, error: 'Invalid recipient JID' }) }
      }
      this.metrics.broadcastsSent += sent
      this.metrics.messagesSent += sent
      this.log('success', `[MOCK] Broadcast completed: ${sent} sent, ${failed} failed`, { source: 'bot' })
      this.emitState()
      return Promise.resolve({ status: 200, data: { ok: true, sent, failed, total: targets.length, results } })
    }
    return Promise.reject(Object.assign(new Error('Not found'), { statusCode: 404 }))
  }

  async getGroups() {
    const { data } = await this.controlRequest('GET', '/groups')
    return data
  }

  async sendMessage(jid, text) {
    const { data } = await this.controlRequest('POST', '/send', { jid, text })
    return data
  }

  async broadcast(payload) {
    const { data } = await this.controlRequest('POST', '/broadcast', payload, { timeoutMs: 180000 })
    return data
  }

  async refreshStatus() {
    if (this.status === 'connected') {
      try {
        const { data } = await this.controlRequest('GET', '/status', null, { timeoutMs: 5000 })
        if (data?.ok) {
          this.liveStatus = data
          if (data.metrics) this.metrics = { ...this.metrics, ...data.metrics }
          if (typeof data.publicMode === 'boolean') this.publicMode = data.publicMode
          this.emitState()
        }
      } catch {}
    }
    return this.getSnapshot()
  }
}

module.exports = { BotManager, normalizePhone, formatPairingCode, stripAnsi }
