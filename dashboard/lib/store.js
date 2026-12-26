'use strict'
const fs = require('fs')
const path = require('path')

function readJson(file, fallback) {
  try {
    if (!fs.existsSync(file)) return fallback
    const raw = fs.readFileSync(file, 'utf8')
    if (!raw.trim()) return fallback
    return JSON.parse(raw)
  } catch {
    return fallback
  }
}

function writeJsonAtomic(file, data, mode) {
  const dir = path.dirname(file)
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', mode ? { mode } : undefined)
  fs.renameSync(tmp, file)
}

function createAudit(file) {
  function readAll() {
    const list = readJson(file, [])
    return Array.isArray(list) ? list : []
  }
  return {
    append(entry) {
      const list = readAll()
      list.push({
        ts: Date.now(),
        actor: String(entry.actor || 'system').slice(0, 64),
        action: String(entry.action || 'unknown').slice(0, 64),
        detail: entry.detail ? String(entry.detail).slice(0, 300) : '',
        ip: entry.ip ? String(entry.ip).slice(0, 64) : '',
      })
      const trimmed = list.slice(-500)
      try { writeJsonAtomic(file, trimmed) } catch {}
      return trimmed[trimmed.length - 1]
    },
    list(limit = 100) {
      const all = readAll()
      return all.slice(-Math.max(1, Math.min(500, Number(limit) || 100))).reverse()
    },
    clear() {
      try { writeJsonAtomic(file, []) } catch {}
    },
  }
}

class RateLimiter {
  constructor({ windowMs = 300000, max = 10 } = {}) {
    this.windowMs = windowMs
    this.max = max
    this.hits = new Map()
  }
  check(key) {
    const now = Date.now()
    const arr = (this.hits.get(key) || []).filter((t) => now - t < this.windowMs)
    if (arr.length >= this.max) {
      const retryAfterMs = this.windowMs - (now - arr[0])
      this.hits.set(key, arr)
      return { allowed: false, retryAfterMs }
    }
    arr.push(now)
    this.hits.set(key, arr)
    if (this.hits.size > 2000) {
      for (const [k, v] of this.hits) {
        if (!v.length || now - v[v.length - 1] > this.windowMs) this.hits.delete(k)
      }
    }
    return { allowed: true, remaining: this.max - arr.length }
  }
  reset(key) { this.hits.delete(key) }
}

function parseCookies(header) {
  const out = {}
  if (typeof header !== 'string' || !header) return out
  for (const part of header.split(';')) {
    const idx = part.indexOf('=')
    if (idx < 0) continue
    const key = part.slice(0, idx).trim()
    const val = part.slice(idx + 1).trim()
    if (!key) continue
    try { out[key] = decodeURIComponent(val) } catch { out[key] = val }
  }
  return out
}

function clientIp(req) {
  return (req.ip || req.socket?.remoteAddress || 'unknown').replace(/^::ffff:/, '')
}

module.exports = { readJson, writeJsonAtomic, createAudit, RateLimiter, parseCookies, clientIp }
