'use strict'
const path = require('path')
const fs = require('fs')

const ROOT = path.resolve(__dirname, '..', '..')
const DB_DIR = path.join(ROOT, 'database')
const DASH_DIR = path.join(DB_DIR, 'dashboard')
const BACKUP_DIR = path.join(DB_DIR, 'backups')
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public')
const CATALOG_PATH = path.resolve(__dirname, '..', 'data', 'commands.json')

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
}

module.exports = {
  ROOT,
  DB_DIR,
  DASH_DIR,
  BACKUP_DIR,
  PUBLIC_DIR,
  CATALOG_PATH,
  AUTH_FILE: path.join(DASH_DIR, 'auth.json'),
  AUDIT_FILE: path.join(DASH_DIR, 'audit.json'),
  RUNTIME_CONFIG: path.join(DB_DIR, 'runtime_config.json'),
  ENV_FILE: path.join(ROOT, '.env'),
  SESSIONS_DIR: path.join(ROOT, process.env.SESSION_NAME || 'sessions'),
  ensureDir,
}
