'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')

const { BackupService, ID_RE } = require('../dashboard/lib/backups')

function setup(t, opts = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ibukun-backups-'))
  const dbDir = path.join(root, 'database')
  const backupDir = path.join(root, 'backups')
  const configPath = path.join(dbDir, 'runtime_config.json')
  fs.mkdirSync(dbDir, { recursive: true })
  fs.writeFileSync(path.join(dbDir, 'owner.json'), JSON.stringify(['2348012345678']))
  fs.writeFileSync(path.join(dbDir, 'sewa.json'), JSON.stringify([{ id: '120363000000000001@g.us', expired: 'PERMANENT' }]))
  fs.writeFileSync(path.join(dbDir, 'broken.json'), '{ not valid json')
  fs.writeFileSync(path.join(dbDir, 'notes.txt'), 'ignored')
  fs.writeFileSync(configPath, JSON.stringify({ botName: 'IBUKUN MD TEST', prefix: '.' }))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return { root, dbDir, backupDir, configPath, svc: new BackupService({ backupDir, dbDir, configPath, maxBackups: opts.maxBackups || 25 }) }
}

test('create snapshots valid JSON files and skips broken ones', (t) => {
  const { svc, backupDir } = setup(t)
  assert.equal(ID_RE.test('backup-20261225-120000'), true)
  assert.equal(ID_RE.test('../escape'), false)

  const manifest = svc.create({ note: 'First snapshot', actor: 'admin' })
  assert.equal(manifest.note, 'First snapshot')
  assert.equal(manifest.actor, 'admin')
  assert.equal(manifest.files.length, 3)
  const names = manifest.files.map((f) => f.name).sort()
  assert.deepEqual(names, ['owner.json', 'runtime_config.json', 'sewa.json'])
  assert.ok(manifest.totalBytes > 0)
  const dir = path.join(backupDir, manifest.id)
  assert.equal(fs.existsSync(path.join(dir, 'manifest.json')), true)
  assert.equal(fs.existsSync(path.join(dir, 'broken.json')), false)
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'owner.json'), 'utf8'))[0], '2348012345678')

  const list = svc.list()
  assert.equal(list.length, 1)
  assert.equal(list[0].id, manifest.id)
  assert.ok(list[0].sizeBytes > 0)
  assert.equal(list[0].fileCount, 3)
  assert.equal(svc.get('../etc'), null)
  assert.equal(svc.get('does-not-exist'), null)
})

test('restore overwrites live data and creates an automatic pre-restore snapshot', async (t) => {
  const { svc, dbDir, configPath } = setup(t)
  const first = svc.create({ note: 'Baseline', actor: 'admin' })

  fs.writeFileSync(configPath, JSON.stringify({ botName: 'CHANGED NAME', prefix: '!' }))
  fs.writeFileSync(path.join(dbDir, 'owner.json'), JSON.stringify(['000000000000']))
  await new Promise((r) => setTimeout(r, 5))

  const result = svc.restore(first.id, { actor: 'admin' })
  assert.equal(result.id, first.id)
  assert.deepEqual(result.restored.sort(), ['owner.json', 'runtime_config.json', 'sewa.json'])
  assert.equal(JSON.parse(fs.readFileSync(configPath, 'utf8')).botName, 'IBUKUN MD TEST')
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dbDir, 'owner.json'), 'utf8')), ['2348012345678'])

  const list = svc.list()
  assert.equal(list.length, 2)
  const pre = list.find((b) => b.id.startsWith('pre-restore-'))
  assert.ok(pre, 'pre-restore safety snapshot must exist')
  assert.match(pre.note, /Auto snapshot before restoring/)
  const preCfg = JSON.parse(fs.readFileSync(path.join(pre.dir || path.join(svc.backupDir, pre.id), 'runtime_config.json'), 'utf8'))
  assert.equal(preCfg.botName, 'CHANGED NAME', 'safety snapshot holds the state prior to restore')

  assert.throws(() => svc.restore('missing-id'), /Backup not found/)
})

test('remove refuses traversal, deletes snapshots and prune keeps the newest N', async (t) => {
  const { svc, backupDir } = setup(t, { maxBackups: 2 })
  assert.throws(() => svc.remove('../outside'), /Invalid backup id/)
  assert.throws(() => svc.remove('missing-id'), /Backup not found/)
  fs.writeFileSync(path.join(backupDir, 'keep.txt'), 'not a backup')
  assert.equal(svc.remove('keep.txt'), false)

  const a = svc.create({ note: 'a' })
  await new Promise((r) => setTimeout(r, 8))
  const b = svc.create({ note: 'b' })
  await new Promise((r) => setTimeout(r, 8))
  const c = svc.create({ note: 'c' })
  const ids = svc.list().map((x) => x.id)
  assert.equal(ids.length, 2, 'prune must cap stored backups at maxBackups')
  assert.ok(ids.includes(c.id) && ids.includes(b.id))
  assert.ok(!ids.includes(a.id), 'oldest backup should be pruned')

  assert.equal(svc.remove(b.id), true)
  assert.equal(svc.list().some((x) => x.id === b.id), false)
})
