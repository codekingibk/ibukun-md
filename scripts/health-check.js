#!/usr/bin/env node
'use strict'

/**
 * IBUKUN MD — local health check.
 * Verifies runtime version, required files, dashboard modules, catalog data,
 * runtime configuration and local state. Exits non-zero when a hard check fails.
 */

const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const results = []
let failed = 0

function ok(label, detail = '') {
  results.push({ level: 'ok', label, detail })
}
function warn(label, detail = '') {
  results.push({ level: 'warn', label, detail })
}
function fail(label, detail = '') {
  failed += 1
  results.push({ level: 'fail', label, detail })
}

function check(label, condition, detail = '') {
  if (condition) ok(label, detail)
  else fail(label, detail)
}

function safeJson(rel) {
  try {
    return { ok: true, value: JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')) }
  } catch (err) {
    return { ok: false, error: err.message }
  }
}

// ------------------------------------------------------------------ runtime
try {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  const major = Number(String(process.versions.node).split('.')[0])
  check('Node.js >= 20', major >= 20, `running v${process.versions.node}`)
  check('Package name is ibukun-md', pkg.name === 'ibukun-md', String(pkg.name))
  check('Package declares Node >= 20', String(pkg.engines?.['node'] || '').includes('20'), String(pkg.engines?.node))
  for (const dep of ['express', 'socket.io', 'qrcode']) {
    check(`Dependency declared: ${dep}`, Boolean(pkg.dependencies?.[dep]), pkg.dependencies?.[dep] || 'missing')
  }
} catch (err) {
  fail('package.json readable', err.message)
}

// -------------------------------------------------------------- core files
const REQUIRED_FILES = [
  'index.js',
  'Ibukun.js',
  'settings.js',
  'jadibot.js',
  'simple.js',
  'module.js',
  'config.json',
  '.env.example',
  '.gitignore',
  'README.md',
  'package.json',
  'install-panel.sh',
  'INSTALL-PANEL.txt',
  'lib/env.js',
  'lib/sewa.js',
  'lib/system/security.js',
  'scripts/generate-command-catalog.js',
  'dashboard/server.js',
  'dashboard/data/commands.json',
  'dashboard/public/index.html',
  'dashboard/public/app.js',
  'dashboard/public/styles.css',
  'dashboard/public/favicon.svg',
  'dashboard/lib/access.js',
  'dashboard/lib/auth.js',
  'dashboard/lib/backups.js',
  'dashboard/lib/bot-manager.js',
  'dashboard/lib/catalog.js',
  'dashboard/lib/config.js',
  'dashboard/lib/env.js',
  'dashboard/lib/paths.js',
  'dashboard/lib/store.js',
  'database/runtime_config.json',
  'database/owner.json',
]
for (const rel of REQUIRED_FILES) {
  check(`File present: ${rel}`, fs.existsSync(path.join(ROOT, rel)))
}

// ---------------------------------------------------------- leftover backups
const leftovers = []
;(function scan(dir) {
  let entries = []
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === 'sessions' || entry.name === '.git') continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) scan(full)
    else if (entry.name.endsWith('.pre-i18n.bak')) leftovers.push(path.relative(ROOT, full))
  }
})(ROOT)
check('No leftover .pre-i18n.bak files', leftovers.length === 0, leftovers.length ? `${leftovers.length} file(s): ${leftovers.slice(0, 3).join(', ')}` : 'clean')

// ------------------------------------------------------------- dependencies
let express = null
try {
  express = require(require.resolve('express', { paths: [path.join(ROOT, 'dashboard')] }))
  ok('Module resolvable: express', typeof express === 'function' ? 'express()' : 'loaded')
} catch (err) {
  fail('Module resolvable: express', err.message)
}
try {
  require.resolve('socket.io', { paths: [path.join(ROOT, 'dashboard')] })
  ok('Module resolvable: socket.io')
} catch (err) {
  fail('Module resolvable: socket.io', err.message)
}
try {
  require.resolve('qrcode', { paths: [path.join(ROOT, 'dashboard')] })
  ok('Module resolvable: qrcode')
} catch (err) {
  fail('Module resolvable: qrcode', err.message)
}

// ------------------------------------------------------- dashboard modules
const dashboard = {}
for (const name of ['store', 'auth', 'config', 'backups', 'access', 'catalog', 'paths', 'bot-manager']) {
  try {
    dashboard[name] = require(path.join(ROOT, 'dashboard', 'lib', `${name}.js`))
    ok(`Dashboard module loads: ${name}`)
  } catch (err) {
    fail(`Dashboard module loads: ${name}`, err.message)
  }
}
let serverModule = null
try {
  serverModule = require(path.join(ROOT, 'dashboard', 'server.js'))
  check('Dashboard server exports factory', typeof serverModule.createDashboardServer === 'function')
} catch (err) {
  fail('Dashboard server loads', err.message)
}

// ------------------------------------------------------------------ catalog
const catalog = safeJson('dashboard/data/commands.json')
if (!catalog.ok) {
  fail('Command catalog is valid JSON', catalog.error)
} else {
  const data = catalog.value
  const commands = Array.isArray(data.commands) ? data.commands : []
  const categories = new Set(commands.map((c) => c.category).filter(Boolean))
  check('Command catalog contains commands', commands.length > 0, `${commands.length} commands / ${categories.size} categories`)
  check('Command catalog total matches entries', Number(data.total) === commands.length, `declared ${data.total}, counted ${commands.length}`)
  if (dashboard.catalog) {
    try {
      const svc = new dashboard.catalog.CommandCatalog({ catalogPath: path.join(ROOT, 'dashboard', 'data', 'commands.json') })
      const meta = svc.meta()
      check('Catalog service reads metadata', meta.total === commands.length, `${meta.total} commands`)
      const sample = commands[0]
      if (sample?.name) {
        const search = svc.search({ q: sample.name, limit: 10 })
        check('Catalog search returns matches', Array.isArray(search.commands) && search.commands.length > 0, `${search.commands?.length || 0} result(s) for "${sample.name}"`)
      }
    } catch (err) {
      fail('Catalog service functional', err.message)
    }
  }
}

// ---------------------------------------------------------- runtime config
const runtime = safeJson('database/runtime_config.json')
if (!runtime.ok) fail('Runtime config is valid JSON', runtime.error)
else {
  const cfg = runtime.value
  check('Runtime config has bot identity', typeof cfg.botName === 'string' && cfg.botName.length > 0, cfg.botName)
  check('Runtime config prefix is valid', typeof cfg.prefix === 'string' && cfg.prefix.length >= 1 && cfg.prefix.length <= 3 && !cfg.prefix.startsWith('/'), JSON.stringify(cfg.prefix))
  if (dashboard.config) {
    try {
      const svc = new dashboard.config.ConfigService({ configPath: path.join(ROOT, 'database', 'runtime_config.json') })
      const current = svc.get()
      check('Runtime config service loads settings', Boolean(current && current.botName), current.timezone)
      const invalid = svc.validatePatch({ prefix: '/' })
      check('Config validation rejects invalid prefix', invalid.ok === false)
    } catch (err) {
      fail('Runtime config service functional', err.message)
    }
  }
}

// ------------------------------------------------------------- database json
let jsonChecked = 0
const jsonProblems = []
const dbDir = path.join(ROOT, 'database')
if (fs.existsSync(dbDir)) {
  for (const entry of fs.readdirSync(dbDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue
    jsonChecked += 1
    try { JSON.parse(fs.readFileSync(path.join(dbDir, entry.name), 'utf8')) }
    catch (err) { jsonProblems.push(`${entry.name}: ${err.message}`) }
  }
}
check('Database JSON files parse', jsonProblems.length === 0, jsonProblems.length ? jsonProblems.slice(0, 3).join('; ') : `${jsonChecked} file(s)`)

// ------------------------------------------------------------- dashboard state
const authFile = path.join(ROOT, 'database', 'dashboard', 'auth.json')
if (fs.existsSync(authFile)) {
  const auth = safeJson('database/dashboard/auth.json')
  if (!auth.ok) fail('Dashboard auth.json is valid JSON', auth.error)
  else {
    const rec = auth.value
    check('Owner account configured', Boolean(rec.username && rec.passwordHash && rec.secret), rec.username ? `username: ${rec.username}` : 'missing fields')
  }
} else {
  warn('Dashboard owner not set up yet', 'open the dashboard and create the owner account on first run')
}
const envFile = path.join(ROOT, '.env')
if (dashboard.config) {
  try {
    const envStatus = dashboard.config.getEnvStatus()
    if (envStatus.configuredCount > 0) ok('Environment integrations', `${envStatus.configuredCount} / ${envStatus.totalCount} configured`)
    else warn('No optional API keys configured', `${envStatus.totalCount} tracked integrations; copy .env.example to .env and fill what you need`)
  } catch (err) {
    fail('Environment status check', err.message)
  }
}
if (!fs.existsSync(envFile)) warn('.env not created yet', 'optional — copy .env.example to .env for API keys')

// --------------------------------------------------------------------- output
const mark = { ok: '[ OK ]', warn: '[WARN]', fail: '[FAIL]' }
console.log(`IBUKUN MD health check — ${ROOT}`)
console.log('')
for (const r of results) {
  console.log(`${mark[r.level]} ${r.label}${r.detail ? ` — ${r.detail}` : ''}`)
}
const warnings = results.filter((r) => r.level === 'warn').length
const passed = results.filter((r) => r.level === 'ok').length
console.log('')
console.log(`Summary: ${passed} passed, ${warnings} warning(s), ${failed} failed`)
process.exitCode = failed > 0 ? 1 : 0
