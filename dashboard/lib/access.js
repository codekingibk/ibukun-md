'use strict'
const fs = require('fs')
const path = require('path')
const { readJson, writeJsonAtomic } = require('./store')

const LISTS = {
  owners: { file: 'owner.json', label: 'Owners', format: 'digits', description: 'Full owner access (raw phone numbers)' },
  premium: { file: 'premium.json', label: 'Premium', format: 'jid', description: 'Premium users who can use limit-gated features' },
  pt: { file: 'Ibukuns.json', label: 'PT / Partners', format: 'jid', description: 'Partner-tier access list' },
  jasher: { file: 'alys.json', label: 'Jasher / Resellers', format: 'jid', description: 'Jasher-tier access list' },
}

const RENTALS_FILE = 'sewa.json'
const UNIT_MS = { s: 1000, m: 60 * 1000, h: 60 * 60 * 1000, d: 24 * 60 * 60 * 1000, y: 365 * 24 * 60 * 60 * 1000 }

function normalizeDigits(input) {
  let value = String(input ?? '').trim()
  if (!value) return ''
  if (value.includes('@')) value = value.split('@')[0]
  if (value.includes(':')) value = value.split(':')[0]
  return value.replace(/[^0-9]/g, '')
}

function validPhone(digits) {
  return /^[0-9]{8,16}$/.test(digits)
}

function parseDuration(raw) {
  const value = String(raw ?? '').trim()
  if (!value) return null
  if (value.toUpperCase() === 'PERMANENT') return 'PERMANENT'
  const m = value.match(/^(\d{1,5})\s*([smhdy])$/i)
  if (!m) return null
  const n = Number(m[1])
  if (!Number.isInteger(n) || n < 1 || n > 100000) return null
  return Date.now() + n * UNIT_MS[m[2].toLowerCase()]
}

class AccessService {
  constructor({ dbDir }) {
    this.dbDir = dbDir
  }

  fileFor(listKey) {
    const meta = LISTS[listKey]
    if (!meta) return null
    return path.join(this.dbDir, meta.file)
  }

  readArray(file) {
    const data = readJson(file, [])
    return Array.isArray(data) ? data : []
  }

  getAll() {
    const lists = {}
    for (const [key, meta] of Object.entries(LISTS)) {
      const entries = this.readArray(path.join(this.dbDir, meta.file))
        .map((v) => String(v))
        .filter(Boolean)
      lists[key] = { ...meta, key, entries, count: entries.length }
    }
    const rentals = this.readArray(path.join(this.dbDir, RENTALS_FILE)).filter((r) => r && typeof r === 'object')
    return { lists, rentals: rentals.map((r) => this.decorateRental(r)) }
  }

  decorateRental(r) {
    const now = Date.now()
    const permanent = r.expired === 'PERMANENT'
    const expiresAt = permanent ? null : Number(r.expired) || 0
    return {
      id: String(r.id || ''),
      name: String(r.name || ''),
      expired: r.expired,
      permanent,
      expiresAt,
      active: permanent || expiresAt > now,
      remainingMs: permanent ? null : Math.max(0, expiresAt - now),
    }
  }

  normalizeEntries(listKey, input) {
    const meta = LISTS[listKey]
    if (!meta) throw Object.assign(new Error('Unknown access list'), { statusCode: 404 })
    const raw = Array.isArray(input) ? input : String(input ?? '').split(/[\s,;]+/)
    const tokens = raw.map((v) => String(v ?? '').trim()).filter(Boolean)
    if (!tokens.length) throw Object.assign(new Error('Provide at least one phone number'), { statusCode: 400 })
    if (tokens.length > 100) throw Object.assign(new Error('Maximum 100 numbers per request'), { statusCode: 400 })
    const normalize = []
    const invalid = []
    for (const token of tokens) {
      const digits = normalizeDigits(token)
      if (!validPhone(digits)) { invalid.push(token.slice(0, 24)); continue }
      normalize.push(meta.format === 'jid' ? `${digits}@s.whatsapp.net` : digits)
    }
    if (invalid.length) {
      throw Object.assign(new Error(`Invalid phone number(s): ${invalid.slice(0, 5).join(', ')} (use 8-16 digits with country code)`), { statusCode: 400 })
    }
    return { meta, tokens: normalize }
  }

  add(listKey, input) {
    const { tokens } = this.normalizeEntries(listKey, input)
    const file = this.fileFor(listKey)
    const current = this.readArray(file).map(String)
    const added = []
    const skipped = []
    for (const t of tokens) {
      if (!current.includes(t)) { current.push(t); added.push(t) }
      else skipped.push(t)
    }
    if (added.length) writeJsonAtomic(file, current)
    return { list: listKey, added, skipped, total: current.length }
  }

  remove(listKey, input) {
    const meta = LISTS[listKey]
    if (!meta) throw Object.assign(new Error('Unknown access list'), { statusCode: 404 })
    const raw = Array.isArray(input) ? input : String(input ?? '').split(/[\s,;]+/)
    const targets = new Set()
    for (const token of raw) {
      const s = String(token ?? '').trim()
      if (!s) continue
      targets.add(s)
      const digits = normalizeDigits(s)
      if (digits) {
        targets.add(digits)
        targets.add(`${digits}@s.whatsapp.net`)
      }
    }
    if (!targets.size) throw Object.assign(new Error('Provide at least one entry to remove'), { statusCode: 400 })
    const file = this.fileFor(listKey)
    const current = this.readArray(file).map(String)
    const remaining = current.filter((entry) => !targets.has(entry) && !targets.has(String(entry).split('@')[0]))
    const removed = current.filter((entry) => !remaining.includes(entry))
    if (removed.length) writeJsonAtomic(file, remaining)
    return { list: listKey, removed, total: remaining.length }
  }

  addRental({ id, duration, name = '' }) {
    const digits = normalizeDigits(id)
    if (!/^[0-9]{5,30}$/.test(digits)) {
      throw Object.assign(new Error('Rental target must be a group JID (digits@g.us) or phone number'), { statusCode: 400 })
    }
    if (String(id).includes('@') && !/@g\.us$/i.test(String(id).trim())) {
      throw Object.assign(new Error('Rental ID must end with @g.us'), { statusCode: 400 })
    }
    const jid = String(id).includes('@') ? `${digits}@g.us` : `${digits}@s.whatsapp.net`
    const expired = parseDuration(duration)
    if (expired === null) {
      throw Object.assign(new Error('Duration must look like 30d, 12h, 30m, 1y or PERMANENT'), { statusCode: 400 })
    }
    const file = path.join(this.dbDir, RENTALS_FILE)
    const rentals = this.readArray(file).filter((r) => r && typeof r === 'object')
    const existing = rentals.find((r) => r.id === jid)
    const label = String(name || '').trim().slice(0, 80)
    if (existing) {
      existing.expired = expired
      if (label) existing.name = label
    } else {
      rentals.push({ id: jid, expired, ...(label ? { name: label } : {}) })
    }
    writeJsonAtomic(file, rentals)
    return { rental: this.decorateRental(existing || rentals[rentals.length - 1]), created: !existing }
  }

  removeRental(id) {
    const raw = String(id ?? '').trim()
    const digits = normalizeDigits(raw)
    const targets = new Set([raw, digits, `${digits}@s.whatsapp.net`, `${digits}@g.us`].filter(Boolean))
    const file = path.join(this.dbDir, RENTALS_FILE)
    const rentals = this.readArray(file).filter((r) => r && typeof r === 'object')
    const remaining = rentals.filter((r) => !targets.has(String(r.id)))
    if (remaining.length === rentals.length) throw Object.assign(new Error('Rental not found'), { statusCode: 404 })
    writeJsonAtomic(file, remaining)
    return { removed: rentals.length - remaining.length, total: remaining.length }
  }
}

module.exports = { AccessService, LISTS, normalizeDigits, validPhone, parseDuration }
