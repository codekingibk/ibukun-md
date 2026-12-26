'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')

const { CommandCatalog, FLAGS } = require('../dashboard/lib/catalog')

const REAL_CATALOG = path.resolve(__dirname, '..', 'dashboard', 'data', 'commands.json')

test('generated command catalog is present and searchable', () => {
  assert.equal(fs.existsSync(REAL_CATALOG), true, 'run "npm run catalog" to regenerate dashboard/data/commands.json')
  const raw = JSON.parse(fs.readFileSync(REAL_CATALOG, 'utf8'))
  assert.ok(Array.isArray(raw.commands) && raw.commands.length > 1000, 'catalog should contain the bot commands')
  assert.equal(raw.total, raw.commands.length)
  const ids = new Set(raw.commands.map((c) => `${c.category}:${c.name}`))
  assert.equal(ids.size, raw.commands.length, 'command names must be unique per category')

  const svc = new CommandCatalog({ catalogPath: REAL_CATALOG })
  const meta = svc.meta()
  assert.equal(meta.total, raw.commands.length)
  assert.ok(meta.categories.length > 5)
  assert.equal(meta.categories.reduce((sum, c) => sum + c.count, 0), meta.total)
  assert.ok(meta.generatedAt)
  assert.deepEqual(FLAGS, ['owner', 'admin', 'group', 'premium', 'botAdmin'])

  const search = svc.search({ q: 'sticker', limit: 5 })
  assert.ok(search.total > 0)
  assert.ok(search.commands.length > 0 && search.commands.length <= 5)
  assert.equal(search.page, 1)
  assert.ok(search.totalPages >= 1)
  assert.ok(search.commands.every((c) => JSON.stringify(c).toLowerCase().includes('sticker')))

  const firstCategory = meta.categories[0].category
  const byCategory = svc.search({ category: firstCategory, limit: 200 })
  assert.ok(byCategory.commands.length > 0)
  assert.ok(byCategory.commands.every((c) => c.category === firstCategory))

  const page1 = svc.search({ limit: 10, page: 1 })
  const page2 = svc.search({ limit: 10, page: 2 })
  assert.equal(page1.commands.length, 10)
  assert.equal(page2.commands.length, 10)
  assert.notEqual(page1.commands[0].name, page2.commands[0].name)
  assert.equal(page1.total, meta.total)

  const clamped = svc.search({ limit: 9999, page: 99999 })
  assert.equal(clamped.page, clamped.totalPages)
  assert.ok(clamped.limit <= 200)

  const noMatch = svc.search({ q: 'zzzz-definitely-no-command-zzzz' })
  assert.equal(noMatch.total, 0)
  assert.deepEqual(noMatch.commands, [])
})

test('catalog handles missing or invalid files gracefully and filters flags', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ibukun-catalog-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const empty = new CommandCatalog({ catalogPath: path.join(dir, 'missing.json') })
  const meta = empty.meta()
  assert.equal(meta.total, 0)
  assert.deepEqual(meta.categories, [])
  assert.equal(empty.search({ q: 'ping' }).total, 0)

  const fixture = path.join(dir, 'commands.json')
  fs.writeFileSync(fixture, JSON.stringify({
    generatedAt: '2026-01-01T00:00:00.000Z',
    total: 3,
    categories: ['main', 'tools'],
    commands: [
      { name: 'ping', category: 'main', flags: [] },
      { name: 'kick', category: 'tools', flags: ['admin', 'group'] },
      { name: 'prem', category: 'main', flags: ['premium'] },
    ],
  }))
  const svc = new CommandCatalog({ catalogPath: fixture })
  assert.equal(svc.search({ q: 'KICK' }).total, 1, 'search should be case-insensitive')
  assert.equal(svc.search({ flag: 'admin' }).total, 1)
  assert.equal(svc.search({ category: 'main' }).total, 2)
  assert.equal(svc.search({ q: 'kick', category: 'main' }).total, 0)
  const meta2 = svc.meta()
  assert.equal(meta2.total, 3)
  assert.equal(meta2.categories.length, 2)
  assert.equal(meta2.categories.find((c) => c.category === 'main').count, 2)
})
