'use strict'
const crypto = require('crypto')
const { readJson, writeJsonAtomic } = require('./store')

const SESSION_COOKIE = 'ibukun_session'
const SCRYPT_KEYLEN = 64

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = crypto.scryptSync(String(password), salt, SCRYPT_KEYLEN).toString('hex')
  return `${salt}:${derived}`
}

function verifyPassword(password, stored) {
  if (typeof stored !== 'string' || !stored.includes(':')) return false
  const [salt, hash] = stored.split(':')
  if (!salt || !hash) return false
  let derived
  try {
    derived = crypto.scryptSync(String(password), salt, SCRYPT_KEYLEN).toString('hex')
  } catch {
    return false
  }
  const a = Buffer.from(hash, 'hex')
  const b = Buffer.from(derived, 'hex')
  if (a.length !== b.length) return false
  try { return crypto.timingSafeEqual(a, b) } catch { return false }
}

function safeEqualString(a, b) {
  const ba = Buffer.from(String(a))
  const bb = Buffer.from(String(b))
  if (ba.length !== bb.length) return false
  try { return crypto.timingSafeEqual(ba, bb) } catch { return false }
}

function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}
function fromB64url(str) {
  return Buffer.from(String(str).replace(/-/g, '+').replace(/_/g, '/'), 'base64')
}

class AuthService {
  constructor({ authFile, sessionTtlMs = 7 * 24 * 3600 * 1000, bootstrap = null }) {
    this.authFile = authFile
    this.sessionTtlMs = sessionTtlMs
    this.record = readJson(authFile, null)
    if (this.record && (!this.record.secret || !this.record.passwordHash)) this.record = null
    // Hosted/ephemeral filesystems reset auth.json on restart. Optional env bootstrap keeps
    // the owner login + session secret stable across those restarts.
    if (!this.record && bootstrap && bootstrap.username && bootstrap.password) {
      this.setup(bootstrap.username, bootstrap.password)
      if (bootstrap.secret) {
        this.record.secret = String(bootstrap.secret)
        writeJsonAtomic(this.authFile, this.record, 0o600)
      }
    }
  }

  isConfigured() { return Boolean(this.record) }

  validateUsername(username) {
    if (typeof username !== 'string') return 'Username is required'
    const u = username.trim()
    if (!/^[A-Za-z0-9_.-]{3,32}$/.test(u)) return 'Username must be 3-32 characters (letters, numbers, . _ -)'
    return null
  }

  validatePassword(password) {
    if (typeof password !== 'string') return 'Password is required'
    if (password.length < 8 || password.length > 200) return 'Password must be 8-200 characters'
    if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return 'Password must include letters and numbers'
    return null
  }

  setup(username, password) {
    if (this.isConfigured()) throw Object.assign(new Error('Dashboard is already configured'), { statusCode: 409 })
    const uErr = this.validateUsername(username)
    if (uErr) throw Object.assign(new Error(uErr), { statusCode: 400 })
    const pErr = this.validatePassword(password)
    if (pErr) throw Object.assign(new Error(pErr), { statusCode: 400 })
    const now = Date.now()
    const record = {
      version: 1,
      username: username.trim(),
      passwordHash: hashPassword(password),
      secret: crypto.randomBytes(32).toString('hex'),
      createdAt: now,
      updatedAt: now,
    }
    writeJsonAtomic(this.authFile, record, 0o600)
    this.record = record
    return { username: record.username, createdAt: now }
  }

  login(username, password) {
    if (!this.isConfigured()) throw Object.assign(new Error('Dashboard is not configured yet'), { statusCode: 409 })
    const okUser = safeEqualString(String(username || '').trim(), this.record.username)
    const okPass = verifyPassword(String(password || ''), this.record.passwordHash)
    if (!okUser || !okPass) throw Object.assign(new Error('Invalid username or password'), { statusCode: 401 })
    return { username: this.record.username }
  }

  changePassword(currentPassword, newPassword) {
    if (!this.isConfigured()) throw Object.assign(new Error('Not configured'), { statusCode: 409 })
    if (!verifyPassword(String(currentPassword || ''), this.record.passwordHash)) {
      throw Object.assign(new Error('Current password is incorrect'), { statusCode: 400 })
    }
    const err = this.validatePassword(newPassword)
    if (err) throw Object.assign(new Error(err), { statusCode: 400 })
    this.record.passwordHash = hashPassword(newPassword)
    this.record.secret = crypto.randomBytes(32).toString('hex')
    this.record.updatedAt = Date.now()
    writeJsonAtomic(this.authFile, this.record, 0o600)
    return { username: this.record.username }
  }

  issueToken(username = this.record?.username) {
    if (!this.record) throw new Error('Not configured')
    const now = Date.now()
    const payload = {
      sub: username,
      iat: now,
      exp: now + this.sessionTtlMs,
      jti: crypto.randomBytes(12).toString('hex'),
    }
    const body = b64url(JSON.stringify(payload))
    const sig = b64url(crypto.createHmac('sha256', this.record.secret).update(body).digest())
    return `${body}.${sig}`
  }

  verifyToken(token) {
    if (!this.record || typeof token !== 'string') return null
    const parts = token.split('.')
    if (parts.length !== 2) return null
    const [body, sig] = parts
    const expected = b64url(crypto.createHmac('sha256', this.record.secret).update(body).digest())
    if (!safeEqualString(sig, expected)) return null
    try {
      const payload = JSON.parse(fromB64url(body).toString('utf8'))
      if (!payload || typeof payload !== 'object') return null
      if (typeof payload.exp !== 'number' || payload.exp < Date.now()) return null
      if (payload.sub !== this.record.username) return null
      return payload
    } catch {
      return null
    }
  }

  verifySessionCookie(cookieHeader) {
    const { parseCookies } = require('./store')
    const cookies = parseCookies(cookieHeader)
    const token = cookies[SESSION_COOKIE] || ''
    return this.verifyToken(token)
  }
}

function buildSessionCookie(token, { maxAgeMs, secure = false } = {}) {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor((maxAgeMs || 7 * 24 * 3600 * 1000) / 1000)}`,
  ]
  if (secure) parts.push('Secure')
  return parts.join('; ')
}

function buildClearCookie() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
}

module.exports = {
  AuthService,
  SESSION_COOKIE,
  hashPassword,
  verifyPassword,
  buildSessionCookie,
  buildClearCookie,
  safeEqualString,
}
