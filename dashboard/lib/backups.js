'use strict'
const fs = require('fs')
const path = require('path')
const { readJson, writeJsonAtomic } = require('./store')

const ID_RE = /^[a-z0-9][a-z0-9-]{3,80}$/

function timestampId(prefix = 'backup') {
  const d = new Date()
  const pad = (n, l = 2) => String(n).padStart(l, '0')
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
  return `${prefix}-${stamp}`
}

function dirSize(dir) {
  let total = 0
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) total += dirSize(full)
    else {
      try { total += fs.statSync(full).size } catch {}
    }
  }
  return total
}

class BackupService {
  constructor({ backupDir, dbDir, configPath, maxBackups = 25 }) {
    this.backupDir = backupDir
    this.dbDir = dbDir
    this.configPath = configPath
    this.maxBackups = maxBackups
  }

  ensure() {
    if (!fs.existsSync(this.backupDir)) fs.mkdirSync(this.backupDir, { recursive: true })
  }

  sourceFiles() {
    const files = []
    const names = new Set()
    if (fs.existsSync(this.dbDir)) {
      for (const entry of fs.readdirSync(this.dbDir, { withFileTypes: true })) {
        if (!entry.isFile() || !entry.name.endsWith('.json') || names.has(entry.name)) continue
        names.add(entry.name)
        files.push({ name: entry.name, from: path.join(this.dbDir, entry.name) })
      }
    }
    if (this.configPath && fs.existsSync(this.configPath)) {
      const name = path.basename(this.configPath)
      const cfg = { name, from: path.resolve(this.configPath) }
      const idx = files.findIndex((f) => f.name === name)
      if (idx >= 0) files[idx] = cfg
      else if (!names.has(name)) files.push(cfg)
    }
    return files
  }

  create({ note = '', prefix = 'backup', actor = 'system' } = {}) {
    this.ensure()
    let id = timestampId(prefix)
    let n = 1
    while (fs.existsSync(path.join(this.backupDir, id))) {
      id = `${timestampId(prefix)}-${n++}`
    }
    const dir = path.join(this.backupDir, id)
    fs.mkdirSync(dir, { recursive: true })
    const manifest = {
      id,
      createdAt: Date.now(),
      note: String(note || '').slice(0, 200),
      actor: String(actor || 'system').slice(0, 64),
      files: [],
      totalBytes: 0,
    }
    for (const f of this.sourceFiles()) {
      try {
        const raw = fs.readFileSync(f.from)
        JSON.parse(raw.toString('utf8'))
        fs.writeFileSync(path.join(dir, f.name), raw)
        manifest.files.push({ name: f.name, size: raw.length })
        manifest.totalBytes += raw.length
      } catch {
        // Skip invalid or unreadable JSON files rather than producing a corrupt backup.
      }
    }
    writeJsonAtomic(path.join(dir, 'manifest.json'), manifest)
    this.prune()
    return manifest
  }

  prune() {
    const list = this.listRaw().sort((a, b) => b.createdAt - a.createdAt)
    for (const item of list.slice(this.maxBackups)) {
      this.remove(item.id, { silent: true })
    }
  }

  listRaw() {
    this.ensure()
    const out = []
    for (const entry of fs.readdirSync(this.backupDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !ID_RE.test(entry.name)) continue
      const dir = path.join(this.backupDir, entry.name)
      const manifest = readJson(path.join(dir, 'manifest.json'), null)
      if (manifest && manifest.id) {
        out.push({ ...manifest, sizeBytes: dirSize(dir), fileCount: Array.isArray(manifest.files) ? manifest.files.length : 0 })
      } else {
        let createdAt = 0
        try { createdAt = fs.statSync(dir).mtimeMs } catch {}
        out.push({ id: entry.name, createdAt, note: 'Unindexed backup folder', actor: 'unknown', files: [], totalBytes: dirSize(dir), sizeBytes: dirSize(dir), fileCount: 0 })
      }
    }
    return out
  }

  list() {
    return this.listRaw().sort((a, b) => b.createdAt - a.createdAt)
  }

  get(id) {
    if (!ID_RE.test(String(id || ''))) return null
    const dir = path.join(this.backupDir, id)
    if (!fs.existsSync(dir)) return null
    const manifest = readJson(path.join(dir, 'manifest.json'), null)
    if (!manifest) return null
    return { ...manifest, dir }
  }

  restore(id, { actor = 'system' } = {}) {
    const backup = this.get(id)
    if (!backup) throw Object.assign(new Error('Backup not found'), { statusCode: 404 })
    if (!fs.existsSync(backup.dir)) throw Object.assign(new Error('Backup folder is missing'), { statusCode: 404 })

    // Automatic safety snapshot before overwriting live data.
    this.create({ note: `Auto snapshot before restoring ${id}`, prefix: 'pre-restore', actor })

    const restored = []
    for (const file of backup.files || []) {
      const name = path.basename(String(file.name || ''))
      if (!name || !name.endsWith('.json')) continue
      const src = path.join(backup.dir, name)
      if (!fs.existsSync(src)) continue
      const raw = fs.readFileSync(src, 'utf8')
      try { JSON.parse(raw) } catch { continue }
      const target = name === 'runtime_config.json' ? this.configPath : path.join(this.dbDir, name)
      const tmp = `${target}.${process.pid}.restore.tmp`
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.writeFileSync(tmp, raw)
      fs.renameSync(tmp, target)
      restored.push(name)
    }
    return { id, restored }
  }

  remove(id, { silent = false } = {}) {
    this.ensure()
    const raw = String(id || '').trim()
    const root = path.resolve(this.backupDir)
    const dir = path.resolve(root, raw)
    const inside = Boolean(raw) && raw === path.basename(raw) && dir.startsWith(root + path.sep)
    if (!inside) {
      if (silent) return false
      throw Object.assign(new Error('Invalid backup id'), { statusCode: 400 })
    }
    if (!fs.existsSync(dir)) {
      if (!ID_RE.test(raw)) {
        if (silent) return false
        throw Object.assign(new Error('Invalid backup id'), { statusCode: 400 })
      }
      if (silent) return false
      throw Object.assign(new Error('Backup not found'), { statusCode: 404 })
    }
    let stat
    try { stat = fs.lstatSync(dir) } catch { stat = null }
    if (!stat || !stat.isDirectory()) return false
    if (!ID_RE.test(raw)) {
      if (silent) return false
      throw Object.assign(new Error('Invalid backup id'), { statusCode: 400 })
    }
    fs.rmSync(dir, { recursive: true, force: true })
    return true
  }
}

module.exports = { BackupService, ID_RE }
