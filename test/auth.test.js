'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')

const {
  AuthService,
  hashPassword,
  verifyPassword,
  buildSessionCookie,
  buildClearCookie,
  safeEqualString,
  SESSION_COOKIE,
} = require('../dashboard/lib/auth')
const { parseCookies } = require('../dashboard/lib/store')

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ibukun-auth-'))
}

test('hashPassword produces salted scrypt hashes that verify', () => {
  const a = hashPassword('TestPass2027x')
  const b = hashPassword('TestPass2027x')
  assert.notEqual(a, b, 'hashes must use unique salts')
  assert.equal(a.split(':').length, 2)
  assert.equal(verifyPassword('TestPass2027x', a), true)
  assert.equal(verifyPassword('WrongPass2027x', a), false)
  assert.equal(verifyPassword('TestPass2027x', b), true)
  assert.equal(verifyPassword('TestPass2027x', 'garbage'), false)
  assert.equal(verifyPassword('TestPass2027x', null), false)
})

test('safeEqualString compares safely and rejects length mismatches', () => {
  assert.equal(safeEqualString('secret', 'secret'), true)
  assert.equal(safeEqualString('secret', 'secreT'), false)
  assert.equal(safeEqualString('short', 'longer'), false)
})

test('AuthService validates setup input and persists an owner record', (t) => {
  const dir = tmpDir()
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const authFile = path.join(dir, 'auth.json')
  const auth = new AuthService({ authFile })
  assert.equal(auth.isConfigured(), false)

  assert.throws(() => auth.setup('ab', 'TestPass2027x'), /Username must be 3-32/)
  assert.throws(() => auth.setup('bad name', 'TestPass2027x'), /Username must be 3-32/)
  assert.throws(() => auth.setup('admin', 'short1'), /Password must be 8-200/)
  assert.throws(() => auth.setup('admin', 'onlyletters'), /letters and numbers/)
  assert.throws(() => auth.setup('admin', '12345678'), /letters and numbers/)

  const res = auth.setup('admin', 'TestPass2027x')
  assert.equal(res.username, 'admin')
  assert.equal(auth.isConfigured(), true)
  assert.equal(auth.record.username, 'admin')

  const saved = JSON.parse(fs.readFileSync(authFile, 'utf8'))
  assert.equal(saved.username, 'admin')
  assert.match(saved.passwordHash, /^[0-9a-f]+:[0-9a-f]+$/)
  assert.equal(saved.secret.length, 64)
  assert.ok(saved.createdAt > 0 && saved.updatedAt > 0)
  assert.ok(!JSON.stringify(saved).includes('TestPass2027x'), 'plaintext password must never be stored')

  assert.throws(() => auth.setup('second', 'AnotherPass2027x'), /already configured/)
})

test('login, token issuing and session cookie verification', (t) => {
  const dir = tmpDir()
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const auth = new AuthService({ authFile: path.join(dir, 'auth.json') })
  auth.setup('owner.one', 'TestPass2027x')

  assert.throws(() => auth.login('owner.one', 'WrongPass2027x'), /Invalid username or password/)
  assert.throws(() => auth.login('nobody', 'TestPass2027x'), /Invalid username or password/)
  assert.deepEqual(auth.login('owner.one', 'TestPass2027x'), { username: 'owner.one' })
  assert.deepEqual(auth.login(' owner.one ', 'TestPass2027x'), { username: 'owner.one' })

  const token = auth.issueToken('owner.one')
  const payload = auth.verifyToken(token)
  assert.equal(payload.sub, 'owner.one')
  assert.ok(payload.exp > Date.now())
  assert.equal(auth.verifyToken(`${token}x`), null, 'tampered signature is rejected')
  assert.equal(auth.verifyToken('not-a-token'), null)
  assert.equal(auth.verifySessionCookie(`${SESSION_COOKIE}=${encodeURIComponent(token)}`).sub, 'owner.one')
  assert.equal(auth.verifySessionCookie('other=1'), null)
})

test('password change requires current password and revokes old tokens', (t) => {
  const dir = tmpDir()
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const authFile = path.join(dir, 'auth.json')
  const auth = new AuthService({ authFile })
  auth.setup('admin', 'TestPass2027x')
  const oldToken = auth.issueToken('admin')
  const oldSecret = auth.record.secret

  assert.throws(() => auth.changePassword('WrongPass2027x', 'NewPass2027x'), /Current password is incorrect/)
  assert.throws(() => auth.changePassword('TestPass2027x', 'short'), /Password must be 8-200/)
  assert.throws(() => auth.changePassword('TestPass2027x', 'lettersOnly'), /letters and numbers/)
  assert.equal(auth.verifyToken(oldToken).sub, 'admin', 'failed changes must not revoke sessions')

  auth.changePassword('TestPass2027x', 'NewPass2027x')
  assert.notEqual(auth.record.secret, oldSecret)
  assert.equal(auth.verifyToken(oldToken), null, 'old session token must be rejected after rotation')
  const newToken = auth.issueToken('admin')
  assert.equal(auth.verifyToken(newToken).sub, 'admin')
  assert.throws(() => auth.login('admin', 'TestPass2027x'), /Invalid username or password/)
  assert.deepEqual(auth.login('admin', 'NewPass2027x'), { username: 'admin' })

  // Fresh instance from disk keeps the rotated secret and new hash.
  const reloaded = new AuthService({ authFile })
  assert.equal(reloaded.verifyToken(oldToken), null)
  assert.equal(reloaded.verifyToken(newToken).sub, 'admin')
})

test('session cookies carry HttpOnly and SameSite flags and parse correctly', () => {
  const cookie = buildSessionCookie('abc.def', { maxAgeMs: 60_000 })
  assert.match(cookie, /^ibukun_session=abc\.def; Path=\/; HttpOnly; SameSite=Lax; Max-Age=60$/)
  assert.match(buildSessionCookie('x', { secure: true }), /Secure$/)
  assert.match(buildClearCookie(), /Max-Age=0/)
  assert.deepEqual(parseCookies('a=1; ibukun_session=abc.def; b=2'), { a: '1', ibukun_session: 'abc.def', b: '2' })
})
