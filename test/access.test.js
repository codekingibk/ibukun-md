'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')

const { AccessService, parseDuration, normalizeDigits, validPhone } = require('../dashboard/lib/access')

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ibukun-access-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return { dir, svc: new AccessService({ dbDir: dir }) }
}

test('helpers normalise phone numbers and durations', () => {
  assert.equal(normalizeDigits('+234 801-234-5678'), '2348012345678')
  assert.equal(normalizeDigits('2348012345678@s.whatsapp.net'), '2348012345678')
  assert.equal(normalizeDigits('2348012345678:12@s.whatsapp.net'), '2348012345678')
  assert.equal(validPhone('2348012345678'), true)
  assert.equal(validPhone('123'), false)
  assert.equal(validPhone('12345678901234567'), false)
  assert.equal(parseDuration('PERMANENT'), 'PERMANENT')
  assert.equal(parseDuration('permanent'), 'PERMANENT')
  assert.equal(parseDuration('30d') > Date.now(), true)
  assert.equal(parseDuration('12h') > Date.now(), true)
  assert.equal(parseDuration('0d'), null)
  assert.equal(parseDuration('30x'), null)
  assert.equal(parseDuration(''), null)
})

test('access lists normalise entries, deduplicate and remove', (t) => {
  const { svc, dir } = setup(t)
  assert.throws(() => svc.add('unknown', '2348012345678'), /Unknown access list/)
  assert.throws(() => svc.add('owners', ''), /Provide at least one phone number/)
  assert.throws(() => svc.add('owners', 'abc, 2348012345678'), /Invalid phone number/)
  assert.throws(() => svc.add('owners', '12345'), /Invalid phone number/)

  const owners = svc.add('owners', ['+2348012345678', '2348012345678', '2348098765432'])
  assert.deepEqual(owners.added, ['2348012345678', '2348098765432'])
  assert.deepEqual(owners.skipped, ['2348012345678'])
  assert.equal(owners.total, 2)
  const again = svc.add('owners', '2348012345678')
  assert.deepEqual(again.added, [])
  assert.equal(again.total, 2)
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'owner.json'), 'utf8')), ['2348012345678', '2348098765432'])

  const premium = svc.add('premium', '2348012345678@c.us')
  assert.deepEqual(premium.added, ['2348012345678@s.whatsapp.net'])
  assert.match(JSON.parse(fs.readFileSync(path.join(dir, 'premium.json'), 'utf8'))[0], /@s\.whatsapp\.net$/)

  const all = svc.getAll()
  assert.equal(all.lists.owners.count, 2)
  assert.equal(all.lists.premium.count, 1)
  assert.equal(all.lists.owners.entries[0], '2348012345678')
  assert.ok(Array.isArray(all.rentals))

  const removed = svc.remove('owners', '2348012345678')
  assert.deepEqual(removed.removed, ['2348012345678'])
  assert.equal(removed.total, 1)
  const removed2 = svc.remove('premium', '2348012345678@s.whatsapp.net')
  assert.deepEqual(removed2.removed, ['2348012345678@s.whatsapp.net'])
  assert.throws(() => svc.remove('owners', ''), /Provide at least one entry/)
  assert.throws(() => svc.remove('nope', '2348012345678'), /Unknown access list/)
})

test('rentals support add, renew, names, PERMANENT and removal', (t) => {
  const { svc, dir } = setup(t)
  assert.throws(() => svc.addRental({ id: 'abc', duration: '7d' }), /Rental target must be/)
  assert.throws(() => svc.addRental({ id: '2348012345678@s.whatsapp.net', duration: '7d' }), /Rental ID must end with @g\.us/)
  assert.throws(() => svc.addRental({ id: '120363000000000001@g.us', duration: '7x' }), /Duration must look like/)

  const created = svc.addRental({ id: '120363000000000001@g.us', duration: '7d', name: 'Study Group' })
  assert.equal(created.created, true)
  assert.equal(created.rental.id, '120363000000000001@g.us')
  assert.equal(created.rental.name, 'Study Group')
  assert.equal(created.rental.permanent, false)
  assert.equal(created.rental.active, true)
  assert.ok(created.rental.expiresAt > Date.now() + 6 * 24 * 3600 * 1000)

  const phone = svc.addRental({ id: '2348012345678', duration: '12h' })
  assert.equal(phone.created, true)
  assert.equal(phone.rental.id, '2348012345678@s.whatsapp.net')
  assert.equal(phone.rental.name, '')

  const renewed = svc.addRental({ id: '120363000000000001@g.us', duration: 'PERMANENT', name: 'VIP Group' })
  assert.equal(renewed.created, false)
  assert.equal(renewed.rental.permanent, true)
  assert.equal(renewed.rental.expiresAt, null)
  assert.equal(renewed.rental.remainingMs, null)
  assert.equal(renewed.rental.name, 'VIP Group')

  const renamed = svc.addRental({ id: '120363000000000001@g.us', duration: 'PERMANENT' })
  assert.equal(renamed.rental.name, 'VIP Group', 'missing name must not clear the stored name')

  const stored = JSON.parse(fs.readFileSync(path.join(dir, 'sewa.json'), 'utf8'))
  assert.equal(stored.length, 2)
  assert.equal(stored.find((r) => r.id.endsWith('@g.us')).name, 'VIP Group')

  const list = svc.getAll().rentals
  assert.equal(list.length, 2)
  assert.ok(list.some((r) => r.permanent && r.name === 'VIP Group'))

  assert.throws(() => svc.removeRental('120363999999999999@g.us'), /Rental not found/)
  const removed = svc.removeRental('120363000000000001@g.us')
  assert.equal(removed.removed, 1)
  assert.equal(removed.total, 1)
  const removedPhone = svc.removeRental('2348012345678@s.whatsapp.net')
  assert.equal(removedPhone.total, 0)
})
