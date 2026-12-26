'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')

const { createDashboardServer } = require('../dashboard/server')
const { ID_RE } = require('../dashboard/lib/backups')

const ROOT = path.resolve(__dirname, '..')
const CATALOG = path.join(ROOT, 'dashboard', 'data', 'commands.json')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function makeServer(t, options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ibukun-api-'))
  const dbDir = path.join(root, 'database')
  const dashboardDataDir = path.join(root, 'dashboard-data')
  const backupDir = path.join(root, 'backups')
  fs.mkdirSync(dbDir, { recursive: true })
  fs.mkdirSync(dashboardDataDir, { recursive: true })
  fs.writeFileSync(path.join(dbDir, 'runtime_config.json'), JSON.stringify({ botName: 'IBUKUN MD TEST', prefix: '.' }, null, 2))
  fs.writeFileSync(path.join(dbDir, 'owner.json'), JSON.stringify([]))
  fs.writeFileSync(path.join(dbDir, 'sewa.json'), JSON.stringify([]))

  const dash = createDashboardServer({
    dbDir,
    dashboardDataDir,
    backupDir,
    mock: true,
    botRoot: ROOT,
    catalogPath: CATALOG,
    ...options,
  })
  const addr = await dash.listen(0, '127.0.0.1')
  t.after(async () => {
    try { await dash.stop() } catch {}
    try { fs.rmSync(root, { recursive: true, force: true }) } catch {}
  })
  return { dash, root, dbDir, dashboardDataDir, backupDir, base: `http://127.0.0.1:${addr.port}` }
}

async function api(base, method, pathname, { body, cookie, csrf = true, headers = {}, rawBody } = {}) {
  const h = { ...headers }
  if (cookie) h.cookie = cookie
  if (body !== undefined || rawBody !== undefined) h['content-type'] = 'application/json'
  if (csrf && method !== 'GET') h['x-requested-with'] = 'ibukun-dashboard'
  const res = await fetch(base + pathname, {
    method,
    headers: h,
    body: rawBody !== undefined ? rawBody : body !== undefined ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let json = null
  try { json = text ? JSON.parse(text) : null } catch {}
  return { status: res.status, headers: res.headers, json, text }
}

function sessionCookie(res) {
  const list = typeof res.headers.getSetCookie === 'function'
    ? res.headers.getSetCookie()
    : [res.headers.get('set-cookie')].filter(Boolean)
  for (const line of list) {
    const match = String(line).match(/ibukun_session=[^;]+/)
    if (match) return match[0]
  }
  return ''
}

async function authenticate(base, username = 'owner', password = 'Ibukundemo2027x') {
  const setup = await api(base, 'POST', '/api/auth/setup', { body: { username, password } })
  assert.equal(setup.status, 201, `setup failed: ${setup.text}`)
  const cookie = sessionCookie(setup)
  assert.ok(cookie.startsWith('ibukun_session='), 'setup must issue a session cookie')
  return { cookie, password, username }
}

test('dashboard auth, CSRF, static serving and security headers', async (t) => {
  const { base, dashboardDataDir } = await makeServer(t)

  // Unconfigured status
  const initial = await api(base, 'GET', '/api/auth/status')
  assert.equal(initial.status, 200)
  assert.equal(initial.json.configured, false)
  assert.equal(initial.json.authenticated, false)
  assert.equal(initial.json.mock, true)

  // Static shell and SPA fallback
  const home = await api(base, 'GET', '/')
  assert.equal(home.status, 200)
  assert.match(home.text, /<div id="root">/)
  assert.match(home.text, /\/app\.js/)
  const csp = home.headers.get('content-security-policy') || ''
  assert.match(csp, /script-src 'self'/)
  assert.match(csp, /frame-ancestors 'none'/)
  assert.equal(home.headers.get('x-frame-options'), 'DENY')
  assert.equal(home.headers.get('x-content-type-options'), 'nosniff')
  const js = await api(base, 'GET', '/app.js')
  assert.equal(js.status, 200)
  assert.match(js.headers.get('content-type') || '', /javascript/)
  assert.ok(js.text.length > 100000)
  const css = await api(base, 'GET', '/app.css')
  assert.equal(css.status, 200)
  assert.match(css.headers.get('content-type') || '', /css/)
  const favicon = await api(base, 'GET', '/favicon.svg')
  assert.equal(favicon.status, 200)
  const deep = await api(base, 'GET', '/some/deep/link')
  assert.equal(deep.status, 200)
  assert.match(deep.text, /<div id="root">/)

  // CSRF protection on state-changing requests
  const noCsrf = await api(base, 'POST', '/api/auth/setup', { body: { username: 'owner', password: 'Ibukundemo2027x' }, csrf: false })
  assert.equal(noCsrf.status, 403)
  const crossOrigin = await api(base, 'POST', '/api/auth/setup', {
    body: { username: 'owner', password: 'Ibukundemo2027x' },
    headers: { origin: 'http://evil.example' },
  })
  assert.equal(crossOrigin.status, 403)
  assert.match(crossOrigin.json.error, /Cross-origin/)

  // Setup validation
  const weak = await api(base, 'POST', '/api/auth/setup', { body: { username: 'owner', password: 'short' } })
  assert.equal(weak.status, 400)
  assert.match(weak.json.error, /Password/)

  // Setup success
  const setup = await api(base, 'POST', '/api/auth/setup', { body: { username: 'owner', password: 'Ibukundemo2027x' } })
  assert.equal(setup.status, 201)
  assert.equal(setup.json.username, 'owner')
  const setCookie = setup.headers.getSetCookie ? setup.headers.getSetCookie().join('\n') : setup.headers.get('set-cookie')
  assert.match(setCookie, /HttpOnly/)
  assert.match(setCookie, /SameSite=Lax/)
  assert.ok(fs.existsSync(path.join(dashboardDataDir, 'auth.json')))
  const cookie = sessionCookie(setup)

  const status = await api(base, 'GET', '/api/auth/status', { cookie })
  assert.equal(status.json.configured, true)
  assert.equal(status.json.authenticated, true)
  assert.equal(status.json.username, 'owner')

  const secondSetup = await api(base, 'POST', '/api/auth/setup', { body: { username: 'other', password: 'Ibukundemo2027x' } })
  assert.equal(secondSetup.status, 409)

  // Auth gate
  const anon = await api(base, 'GET', '/api/overview')
  assert.equal(anon.status, 401)
  const badLogin = await api(base, 'POST', '/api/auth/login', { body: { username: 'owner', password: 'WrongPass123' } })
  assert.equal(badLogin.status, 401)
  const login = await api(base, 'POST', '/api/auth/login', { body: { username: 'owner', password: 'Ibukundemo2027x' } })
  assert.equal(login.status, 200)
  const loginCookie = sessionCookie(login)
  assert.ok(loginCookie)

  const overview = await api(base, 'GET', '/api/overview', { cookie: loginCookie })
  assert.equal(overview.status, 200)
  assert.equal(overview.json.bot.mode, 'mock')
  assert.ok(overview.json.counts.commands > 1000)
  assert.ok(overview.json.counts.categories > 5)

  // CSRF again while authenticated
  const patchNoHeader = await api(base, 'PATCH', '/api/config', { body: { patch: { botName: 'Hacked' } }, cookie: loginCookie, csrf: false })
  assert.equal(patchNoHeader.status, 403)
  const patchBadOrigin = await api(base, 'PATCH', '/api/config', {
    body: { patch: { botName: 'Hacked' } },
    cookie: loginCookie,
    headers: { origin: 'http://evil.example' },
  })
  assert.equal(patchBadOrigin.status, 403)
  const badJson = await api(base, 'PATCH', '/api/config', { rawBody: '{not json', cookie: loginCookie })
  assert.equal(badJson.status, 400)
  assert.match(badJson.json.error, /Invalid JSON/)
  const unknownApi = await api(base, 'GET', '/api/nope', { cookie: loginCookie })
  assert.equal(unknownApi.status, 404)
  assert.equal(unknownApi.json.ok, false)

  // Password change rotates the session secret
  const wrongCurrent = await api(base, 'POST', '/api/auth/password', {
    body: { currentPassword: 'WrongPass123', newPassword: 'NewSecret2027x' },
    cookie: loginCookie,
  })
  assert.equal(wrongCurrent.status, 400)
  const changed = await api(base, 'POST', '/api/auth/password', {
    body: { currentPassword: 'Ibukundemo2027x', newPassword: 'NewSecret2027x' },
    cookie: loginCookie,
  })
  assert.equal(changed.status, 200)
  const newCookie = sessionCookie(changed)
  assert.ok(newCookie && newCookie !== loginCookie)
  const oldSession = await api(base, 'GET', '/api/overview', { cookie: loginCookie })
  assert.equal(oldSession.status, 401)
  const newSession = await api(base, 'GET', '/api/overview', { cookie: newCookie })
  assert.equal(newSession.status, 200)
  const oldPass = await api(base, 'POST', '/api/auth/login', { body: { username: 'owner', password: 'Ibukundemo2027x' } })
  assert.equal(oldPass.status, 401)
  const newPass = await api(base, 'POST', '/api/auth/login', { body: { username: 'owner', password: 'NewSecret2027x' } })
  assert.equal(newPass.status, 200)

  // Optional bearer token access
  const previousToken = process.env.DASHBOARD_API_TOKEN
  process.env.DASHBOARD_API_TOKEN = 'qa-bearer-token-0123456789'
  try {
    const noToken = await api(base, 'GET', '/api/overview')
    assert.equal(noToken.status, 401)
    const bearer = await api(base, 'GET', '/api/overview', { headers: { authorization: 'Bearer qa-bearer-token-0123456789' } })
    assert.equal(bearer.status, 200)
    const bearerNoCsrf = await api(base, 'PATCH', '/api/config', {
      body: { patch: { botName: 'Bearer Bot' } },
      csrf: false,
      headers: { authorization: 'Bearer qa-bearer-token-0123456789' },
    })
    assert.equal(bearerNoCsrf.status, 200)
    assert.equal(bearerNoCsrf.json.config.botName, 'Bearer Bot')
    const bearerPassword = await api(base, 'POST', '/api/auth/password', {
      body: { currentPassword: 'NewSecret2027x', newPassword: 'Another2027xx' },
      cookie: newCookie,
      headers: { authorization: 'Bearer qa-bearer-token-0123456789' },
    })
    assert.equal(bearerPassword.status, 403)
  } finally {
    if (previousToken === undefined) delete process.env.DASHBOARD_API_TOKEN
    else process.env.DASHBOARD_API_TOKEN = previousToken
  }

  // Logout clears the cookie
  const logout = await api(base, 'POST', '/api/auth/logout', { cookie: newCookie })
  assert.equal(logout.status, 200)
  const cleared = logout.headers.getSetCookie ? logout.headers.getSetCookie().join('\n') : logout.headers.get('set-cookie')
  assert.match(cleared || '', /Max-Age=0/)
  await sleep(20)
})

test('dashboard config, access, backups, catalog and env APIs', async (t) => {
  const { base, dbDir } = await makeServer(t)
  const { cookie } = await authenticate(base)

  // Overview shape
  const overview = await api(base, 'GET', '/api/overview', { cookie })
  assert.equal(overview.status, 200)
  assert.equal(overview.json.config.botName, 'IBUKUN MD TEST')
  assert.equal(overview.json.system.mock, true)
  assert.equal(typeof overview.json.system.node, 'string')
  assert.ok(overview.json.counts.envTotal >= 25)
  assert.ok(Array.isArray(overview.json.audit))

  // Config read / validate / update
  const cfg = await api(base, 'GET', '/api/config', { cookie })
  assert.equal(cfg.status, 200)
  assert.equal(cfg.json.config.timezone, 'Africa/Lagos')
  assert.equal(typeof cfg.json.env.fileExists, 'boolean')
  assert.equal(cfg.json.env.items.length, 68)

  const env = await api(base, 'GET', '/api/env', { cookie })
  assert.equal(env.status, 200)
  assert.equal(env.json.env.items.length, 68)
  assert.ok(!JSON.stringify(env.json.env).includes('sk-'))

  const badCfg = await api(base, 'PATCH', '/api/config', {
    body: { patch: { prefix: '/', ownerNumber: 'abc', dashboard: { logRetention: 10, unknown: 1 }, desktop: 'x' } },
    cookie,
  })
  assert.equal(badCfg.status, 400)
  assert.equal(badCfg.json.ok, false)
  assert.match(badCfg.json.errors.prefix, /Prefix cannot start with/)
  assert.match(badCfg.json.errors.ownerNumber, /Owner number/)
  assert.match(badCfg.json.errors['dashboard.logRetention'], /between 100 and 5000/)
  assert.equal(badCfg.json.errors['dashboard.unknown'], 'Unknown dashboard setting')
  assert.equal(badCfg.json.errors.desktop, 'Unknown setting')

  const badPatchShape = await api(base, 'PATCH', '/api/config', { body: { patch: [] }, cookie })
  assert.equal(badPatchShape.status, 400)

  const goodCfg = await api(base, 'PATCH', '/api/config', {
    body: { patch: { botName: 'IBUKUN MD QA', autoRead: true, ownerNumber: '+234 801 234 5678, 2348098765432', dashboard: { logRetention: 1500 } } },
    cookie,
  })
  assert.equal(goodCfg.status, 200)
  assert.equal(goodCfg.json.config.botName, 'IBUKUN MD QA')
  assert.equal(goodCfg.json.config.autoRead, true)
  assert.equal(goodCfg.json.config.ownerNumber, '2348012345678,2348098765432')
  assert.equal(goodCfg.json.config.dashboard.logRetention, 1500)
  const stored = JSON.parse(fs.readFileSync(path.join(dbDir, 'runtime_config.json'), 'utf8'))
  assert.equal(stored.botName, 'IBUKUN MD QA')

  // Access lists
  const badAccess = await api(base, 'POST', '/api/access/owners', { body: { numbers: '123' }, cookie })
  assert.equal(badAccess.status, 400)
  assert.match(badAccess.json.error, /Invalid phone number/)
  const unknownList = await api(base, 'POST', '/api/access/unknown', { body: { numbers: '2348012345678' }, cookie })
  assert.equal(unknownList.status, 404)
  const added = await api(base, 'POST', '/api/access/owners', { body: { numbers: ['+2348012345678', '2348012345678', '2348098765432'] }, cookie })
  assert.equal(added.status, 201)
  assert.deepEqual(added.json.added, ['2348012345678', '2348098765432'])
  assert.deepEqual(added.json.skipped, ['2348012345678'])
  assert.equal(added.json.total, 2)
  const premium = await api(base, 'POST', '/api/access/premium', { body: { number: '2348012345678' }, cookie })
  assert.equal(premium.status, 201)
  assert.equal(premium.json.added[0], '2348012345678@s.whatsapp.net')
  const access = await api(base, 'GET', '/api/access', { cookie })
  assert.equal(access.status, 200)
  assert.equal(access.json.lists.owners.count, 2)
  assert.equal(access.json.lists.premium.count, 1)
  const removed = await api(base, 'DELETE', '/api/access/owners', { body: { numbers: '2348012345678' }, cookie })
  assert.equal(removed.status, 200)
  assert.deepEqual(removed.json.removed, ['2348012345678'])
  assert.equal(removed.json.total, 1)

  // Rentals
  const badRental = await api(base, 'POST', '/api/access/rentals', { body: { id: 'not-a-jid', duration: '7d' }, cookie })
  assert.equal(badRental.status, 400)
  const rental = await api(base, 'POST', '/api/access/rentals', {
    body: { id: '120363000000000001@g.us', duration: '7d', name: 'QA Group' },
    cookie,
  })
  assert.equal(rental.status, 201)
  assert.equal(rental.json.created, true)
  assert.equal(rental.json.rental.name, 'QA Group')
  assert.equal(rental.json.rental.active, true)
  const rentalList = await api(base, 'GET', '/api/access', { cookie })
  assert.equal(rentalList.json.rentals.length, 1)
  const removeRental = await api(base, 'DELETE', '/api/access/rentals', { body: { id: '120363000000000001@g.us' }, cookie })
  assert.equal(removeRental.status, 200)
  assert.equal(removeRental.json.removed, 1)
  const removeMissingRental = await api(base, 'DELETE', '/api/access/rentals', { body: { id: '120363000000000099@g.us' }, cookie })
  assert.equal(removeMissingRental.status, 404)

  // Backups
  const noBackups = await api(base, 'GET', '/api/backups', { cookie })
  assert.equal(noBackups.status, 200)
  assert.deepEqual(noBackups.json.backups, [])
  const created = await api(base, 'POST', '/api/backups', { body: { note: 'API test snapshot' }, cookie })
  assert.equal(created.status, 201)
  const backupId = created.json.backup.id
  assert.equal(ID_RE.test(backupId), true)
  assert.equal(created.json.backup.note, 'API test snapshot')
  assert.ok(created.json.backup.files.length >= 2)
  const list = await api(base, 'GET', '/api/backups', { cookie })
  assert.equal(list.json.backups.length, 1)
  assert.equal(list.json.maxBackups, 25)
  const restore = await api(base, 'POST', `/api/backups/${backupId}/restore`, { body: {}, cookie })
  assert.equal(restore.status, 200)
  assert.equal(restore.json.id, backupId)
  assert.ok(restore.json.restored.includes('runtime_config.json'))
  const listAfterRestore = await api(base, 'GET', '/api/backups', { cookie })
  assert.equal(listAfterRestore.json.backups.length, 2)
  const pre = listAfterRestore.json.backups.find((b) => b.id.startsWith('pre-restore-'))
  assert.ok(pre, 'restore must take an automatic pre-restore snapshot')
  const del = await api(base, 'DELETE', `/api/backups/${backupId}`, { cookie })
  assert.equal(del.status, 200)
  const delPre = await api(base, 'DELETE', `/api/backups/${pre.id}`, { cookie })
  assert.equal(delPre.status, 200)
  const delMissing = await api(base, 'DELETE', '/api/backups/missing-id', { cookie })
  assert.equal(delMissing.status, 404)
  const afterDel = await api(base, 'GET', '/api/backups', { cookie })
  assert.deepEqual(afterDel.json.backups, [])
  // Deleting must not escape the backup directory.
  const traversal = await api(base, 'DELETE', '/api/backups/..%2Fescape', { cookie })
  assert.ok([400, 404].includes(traversal.status), `unexpected traversal status ${traversal.status}`)

  // Catalog
  const meta = await api(base, 'GET', '/api/commands/meta', { cookie })
  assert.equal(meta.status, 200)
  assert.ok(meta.json.total > 1000)
  assert.equal(meta.json.categories.reduce((sum, c) => sum + c.count, 0), meta.json.total)
  const search = await api(base, 'GET', '/api/commands?q=sticker&limit=5', { cookie })
  assert.equal(search.status, 200)
  assert.ok(search.json.total > 0)
  assert.ok(search.json.commands.length > 0 && search.json.commands.length <= 5)
  assert.ok(search.json.commands.every((c) => JSON.stringify(c).toLowerCase().includes('sticker')))
  const firstCategory = meta.json.categories[0].category
  const byCategory = await api(base, 'GET', `/api/commands?category=${encodeURIComponent(firstCategory)}&limit=25`, { cookie })
  assert.equal(byCategory.status, 200)
  assert.ok(byCategory.json.commands.length > 0)
  assert.ok(byCategory.json.commands.every((c) => c.category === firstCategory))
  const noMatch = await api(base, 'GET', '/api/commands?q=zzzz-no-such-command', { cookie })
  assert.equal(noMatch.json.total, 0)
  assert.deepEqual(noMatch.json.commands, [])

  await sleep(20)
})

test('dashboard mock bot pairing, messaging, logs and audit trail', async (t) => {
  const { base } = await makeServer(t)
  const { cookie } = await authenticate(base)

  const initial = await api(base, 'GET', '/api/bot/status', { cookie })
  assert.equal(initial.status, 200)
  assert.equal(initial.json.bot.status, 'stopped')
  assert.equal(initial.json.bot.connected, false)
  assert.equal(initial.json.bot.mode, 'mock')

  // Pairing validation and mock code flow
  const badPair = await api(base, 'POST', '/api/bot/pair', { body: { method: 'code', phone: 'abc' }, cookie })
  assert.equal(badPair.status, 400)
  const pair = await api(base, 'POST', '/api/bot/pair', { body: { method: 'code', phone: '+234 801 234 5678' }, cookie })
  assert.equal(pair.status, 202)
  assert.equal(pair.json.ok, true)
  await sleep(900)
  const pairing = await api(base, 'GET', '/api/bot/status', { cookie })
  assert.equal(pairing.json.bot.status, 'pairing')
  assert.equal(pairing.json.bot.pairing.method, 'code')
  assert.equal(pairing.json.bot.pairing.code, 'IBUK-UNMD')
  assert.ok(pairing.json.bot.pairing.expiresAt > Date.now())
  assert.equal(pairing.json.bot.pairing.phone, '2348012345678')

  // Sending/broadcasting before connect must fail cleanly
  const earlySend = await api(base, 'POST', '/api/bot/send', { body: { jid: '120363000000000002@g.us', text: 'too early' }, cookie })
  assert.equal(earlySend.status, 503)

  const complete = await api(base, 'POST', '/api/bot/mock/complete', { body: {}, cookie })
  assert.equal(complete.status, 200)
  assert.equal(complete.json.bot.connected, true)
  assert.equal(complete.json.bot.status, 'connected')
  assert.equal(complete.json.bot.user.name, 'IBUKUN Demo')

  // Pairing a new device while connected is refused
  const pairWhileConnected = await api(base, 'POST', '/api/bot/pair', { body: { method: 'qr' }, cookie })
  assert.equal(pairWhileConnected.status, 409)

  // Groups
  const groups = await api(base, 'GET', '/api/bot/groups', { cookie })
  assert.equal(groups.status, 200)
  assert.equal(groups.json.groups.length, 3)

  // Send validation
  const badJid = await api(base, 'POST', '/api/bot/send', { body: { jid: 'not-a-jid', text: 'hello' }, cookie })
  assert.equal(badJid.status, 400)
  const emptyText = await api(base, 'POST', '/api/bot/send', { body: { jid: '120363000000000002@g.us', text: '   ' }, cookie })
  assert.equal(emptyText.status, 400)
  const longText = await api(base, 'POST', '/api/bot/send', { body: { jid: '120363000000000002@g.us', text: 'x'.repeat(8001) }, cookie })
  assert.equal(longText.status, 400)

  const sent = await api(base, 'POST', '/api/bot/send', { body: { jid: '120363000000000002@g.us', text: 'Hello from the API test' }, cookie })
  assert.equal(sent.status, 200)
  assert.match(sent.json.id, /^MOCK-/)

  // Broadcast validation
  const badDelay = await api(base, 'POST', '/api/bot/broadcast', { body: { text: 'hi', targets: 'groups', delayMs: 100 }, cookie })
  assert.equal(badDelay.status, 400)
  const badTargets = await api(base, 'POST', '/api/bot/broadcast', { body: { text: 'hi', targets: ['not-a-jid'] }, cookie })
  assert.equal(badTargets.status, 400)
  const noTargets = await api(base, 'POST', '/api/bot/broadcast', { body: { text: 'hi', targets: [] }, cookie })
  assert.equal(noTargets.status, 400)
  const tooMany = await api(base, 'POST', '/api/bot/broadcast', {
    body: { text: 'hi', targets: Array.from({ length: 101 }, (_, i) => `23480123${String(10000 + i)}`) },
    cookie,
  })
  assert.equal(tooMany.status, 400)

  const broadcast = await api(base, 'POST', '/api/bot/broadcast', { body: { text: 'Broadcast from API test', targets: 'groups', delayMs: 300 }, cookie })
  assert.equal(broadcast.status, 200)
  assert.equal(broadcast.json.sent, 3)
  assert.equal(broadcast.json.failed, 0)
  assert.equal(broadcast.json.total, 3)
  assert.equal(broadcast.json.results.length, 3)

  const directBroadcast = await api(base, 'POST', '/api/bot/broadcast', {
    body: { text: 'Direct broadcast', targets: ['2348012345678'], delayMs: 300 },
    cookie,
  })
  assert.equal(directBroadcast.status, 200)
  assert.equal(directBroadcast.json.sent, 1)

  // Logs
  const logs = await api(base, 'GET', '/api/logs?limit=500', { cookie })
  assert.equal(logs.status, 200)
  assert.ok(logs.json.logs.length > 0)
  assert.ok(logs.json.logs.every((l) => typeof l.id === 'number' && typeof l.text === 'string' && typeof l.level === 'string'))
  assert.ok(logs.json.logs.some((l) => /Mock device linked/.test(l.text)))
  const warnLogs = await api(base, 'GET', '/api/logs?level=info&limit=100', { cookie })
  assert.ok(warnLogs.json.logs.every((l) => l.level === 'info'))
  const mockLogs = await api(base, 'GET', '/api/logs?q=MOCK&limit=100', { cookie })
  assert.ok(mockLogs.json.logs.length > 0)
  assert.ok(mockLogs.json.logs.every((l) => l.text.toLowerCase().includes('mock')))
  const since = await api(base, 'GET', `/api/logs?sinceId=${logs.json.logs[logs.json.logs.length - 1].id}`, { cookie })
  assert.deepEqual(since.json.logs, [])
  const clearedLogs = await api(base, 'DELETE', '/api/logs', { cookie })
  assert.equal(clearedLogs.status, 200)
  const logsAfterClear = await api(base, 'GET', '/api/logs', { cookie })
  assert.deepEqual(logsAfterClear.json.logs, [])

  // Unlink and QR pairing flow
  const unlink = await api(base, 'POST', '/api/bot/mock/unlink', { body: {}, cookie })
  assert.equal(unlink.status, 200)
  assert.equal(unlink.json.bot.connected, false)
  assert.equal(unlink.json.bot.status, 'stopped')

  const qrPair = await api(base, 'POST', '/api/bot/pair', { body: { method: 'qr' }, cookie })
  assert.equal(qrPair.status, 202)
  await sleep(300)
  const qrState = await api(base, 'GET', '/api/bot/status', { cookie })
  assert.equal(qrState.json.bot.status, 'pairing')
  assert.equal(qrState.json.bot.pairing.method, 'qr')
  assert.match(qrState.json.bot.pairing.qrDataUrl || '', /^data:image\/png;base64,/)
  assert.ok(qrState.json.bot.pairing.qr)

  const stopped = await api(base, 'POST', '/api/bot/stop', { body: {}, cookie })
  assert.equal(stopped.status, 200)
  assert.equal(stopped.json.bot.status, 'stopped')
  assert.equal(stopped.json.bot.connected, false)

  // Audit trail
  const audit = await api(base, 'GET', '/api/audit?limit=200', { cookie })
  assert.equal(audit.status, 200)
  const actions = new Set(audit.json.entries.map((e) => e.action))
  for (const expected of ['auth.setup', 'bot.pair_code', 'bot.mock_complete', 'bot.send', 'bot.broadcast', 'bot.stop', 'logs.clear', 'bot.mock_unlink']) {
    assert.ok(actions.has(expected), `missing audit action ${expected}`)
  }
  assert.ok(audit.json.entries.every((e) => e.actor && e.action && typeof e.ts === 'number'))

  const clearedAudit = await api(base, 'DELETE', '/api/audit', { cookie })
  assert.equal(clearedAudit.status, 200)
  const auditAfter = await api(base, 'GET', '/api/audit', { cookie })
  assert.equal(auditAfter.json.entries.length, 1)
  assert.equal(auditAfter.json.entries[0].action, 'audit.clear')

  await sleep(20)
})
