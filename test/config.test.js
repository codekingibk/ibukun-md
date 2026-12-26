'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')

const { ConfigService, DEFAULTS, getEnvStatus, isValidTimezone } = require('../dashboard/lib/config')

function setup(t, initial) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ibukun-config-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const configPath = path.join(dir, 'runtime_config.json')
  if (initial) fs.writeFileSync(configPath, JSON.stringify(initial, null, 2))
  return { dir, configPath, svc: new ConfigService({ configPath }) }
}

test('defaults are returned when runtime_config.json is missing', (t) => {
  const { svc } = setup(t)
  const cfg = svc.get()
  assert.equal(cfg.botName, DEFAULTS.botName)
  assert.equal(cfg.prefix, '.')
  assert.equal(cfg.timezone, 'Africa/Lagos')
  assert.equal(cfg.publicMode, true)
  assert.equal(cfg.autoRead, false)
  assert.deepEqual(cfg.dashboard, { autoRestart: true, logRetention: 1200 })
  assert.equal(DEFAULTS.ownerNumber, '')
  assert.equal(DEFAULTS.botNumber, '')
})

test('stored values override defaults and unknown keys are preserved', (t) => {
  const { svc, configPath } = setup(t, { botName: 'Custom Bot', autoRead: true, dashboard: { logRetention: 1500 }, spotify_backup_token: 'keep-me' })
  const cfg = svc.get()
  assert.equal(cfg.botName, 'Custom Bot')
  assert.equal(cfg.autoRead, true)
  assert.equal(cfg.dashboard.logRetention, 1500)
  assert.equal(cfg.dashboard.autoRestart, true, 'missing nested keys fall back to defaults')

  const res = svc.update({ desktop: 'x', botName: 'Renamed Bot' })
  assert.equal(res.ok, false)
  assert.equal(res.errors.desktop, 'Unknown setting')
  assert.equal(svc.update({ botName: 'Renamed Bot' }).ok, true)
  const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'))
  assert.equal(raw.botName, 'Renamed Bot')
  assert.equal(raw.spotify_backup_token, 'keep-me')
  assert.equal(raw.dashboard.autoRestart, true)
  assert.equal(raw.dashboard.logRetention, 1500, 'stored nested settings survive unrelated updates')
})

test('validation rejects malformed settings with field errors', (t) => {
  const { svc } = setup(t)
  const bad = svc.validatePatch({
    botName: '',
    ownerName: '',
    prefix: '/',
    timezone: 'Mars/Olympus',
    website: 'ftp://example.com',
    supportGroup: 'not a url',
    channelJid: '12345@g.us',
    thumbnail: 'javascript:alert(1)',
    publicMode: 'yes',
    dashboard: { autoRestart: 'no', logRetention: 50, unknown: true },
    nope: 1,
  })
  assert.equal(bad.ok, false)
  assert.equal(bad.errors.botName, 'Bot name is required')
  assert.equal(bad.errors.ownerName, 'Owner name is required')
  assert.equal(bad.errors.prefix, 'Prefix cannot start with "/"')
  assert.match(bad.errors.timezone, /Unknown IANA timezone/)
  assert.equal(bad.errors.website, 'Must be an http(s) URL')
  assert.equal(bad.errors.supportGroup, 'Must be an http(s) URL')
  assert.match(bad.errors.channelJid, /Channel JID must look like/)
  assert.equal(bad.errors.thumbnail, 'Must be an http(s) URL or a local file path')
  assert.equal(bad.errors.publicMode, 'Must be true or false')
  assert.equal(bad.errors['dashboard.autoRestart'], 'Must be true or false')
  assert.match(bad.errors['dashboard.logRetention'], /between 100 and 5000/)
  assert.equal(bad.errors['dashboard.unknown'], 'Unknown dashboard setting')
  assert.equal(bad.errors.nope, 'Unknown setting')
  assert.equal(svc.validatePatch(null).ok, false)
  assert.equal(svc.validatePatch([]).ok, false)
})

test('validation accepts good values and normalises phone settings', (t) => {
  const { svc, configPath } = setup(t)
  const res = svc.validatePatch({
    botName: 'IBUKUN MD',
    prefix: '!',
    timezone: 'UTC',
    website: 'https://example.com',
    supportGroup: 'https://chat.whatsapp.com/abc',
    channelJid: '120363000000000000@newsletter',
    thumbnail: 'https://example.com/thumb.jpg',
    welcomeBg: 'media/welcome.jpg',
    ownerNumber: '+234 801 234 5678, 2348098765432',
    botNumber: '2348012345678',
    autoRead: true,
    autoTyping: false,
    dashboard: { autoRestart: false, logRetention: 2000 },
  })
  assert.equal(res.ok, true, JSON.stringify(res.errors))
  assert.equal(res.value.prefix, '!')
  assert.equal(res.value.timezone, 'UTC')
  assert.match(res.value.ownerNumber, /^2348012345678,2348098765432$/)
  assert.equal(res.value.botNumber, '2348012345678')

  assert.equal(svc.update({ botName: 'Demo', ownerNumber: 'abc' }).ok, false)
  assert.equal(svc.update({ botNumber: '12' }).ok, false)
  assert.equal(svc.update({ botName: 'Demo', ownerNumber: '+2348012345678', dashboard: { logRetention: 900 } }).ok, true)
  const saved = JSON.parse(fs.readFileSync(configPath, 'utf8'))
  assert.equal(saved.botName, 'Demo')
  assert.equal(saved.ownerNumber, '2348012345678')
  assert.equal(saved.dashboard.logRetention, 900)
  assert.equal(saved.dashboard.autoRestart, true)
  assert.equal(saved.prefix, '.', 'unpatched fields keep defaults')
})

test('timezone helper and env status are consistent', () => {
  assert.equal(isValidTimezone('Africa/Lagos'), true)
  assert.equal(isValidTimezone('Asia/Jakarta'), true)
  assert.equal(isValidTimezone('UTC'), true)
  assert.equal(isValidTimezone('Not/AZone'), false)

  const env = getEnvStatus()
  assert.ok(Array.isArray(env.items))
  assert.equal(env.items.length, 68)
  assert.equal(env.totalCount, 68)
  assert.equal(env.configuredCount, env.items.filter((i) => i.configured).length)
  assert.equal(typeof env.fileExists, 'boolean')
  assert.ok(env.items.some((i) => i.key === 'YOUTUBE_API_KEY'))
  assert.ok(env.items.some((i) => i.key === 'DASHBOARD_API_TOKEN'))
  assert.ok(!JSON.stringify(env.items).includes('sk-'), 'env status must never leak secret values')
})
