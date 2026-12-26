import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../lib/api.js'
import { useConfirm, useToast } from '../lib/context.jsx'
import { fmtDateTime, fmtDuration, fmtNum, relTime } from '../lib/format.js'
import { Icon } from '../components/Icons.jsx'
import {
  Card, CardHead, Chip, EmptyState, IconButton, NoteBox, SegTabs, Spinner,
} from '../components/ui.jsx'

const LIST_TABS = [
  { key: 'owners', label: 'Owners', icon: 'shield' },
  { key: 'premium', label: 'Premium', icon: 'sparkles' },
  { key: 'pt', label: 'PT / Partners', icon: 'users' },
  { key: 'jasher', label: 'Jasher / Resellers', icon: 'link' },
  { key: 'rentals', label: 'Group rentals', icon: 'clock' },
]

export function AccessView() {
  const toast = useToast()
  const confirm = useConfirm()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [tab, setTab] = useState('owners')
  const [busy, setBusy] = useState('')

  // List-entry add form
  const [addText, setAddText] = useState('')
  const [addError, setAddError] = useState('')

  // Rental add form
  const [rentalId, setRentalId] = useState('')
  const [rentalDuration, setRentalDuration] = useState('30d')
  const [rentalName, setRentalName] = useState('')
  const [rentalError, setRentalError] = useState('')

  const load = useCallback(async () => {
    const res = await api.get('/api/access')
    setData(res)
    return res
  }, [])

  useEffect(() => {
    let alive = true
    setLoading(true)
    setLoadError('')
    load().catch((err) => {
      if (alive) setLoadError((err && err.message) || 'Could not load access lists')
    }).finally(() => {
      if (alive) setLoading(false)
    })
    return () => { alive = false }
  }, [load])

  // Clear the add form when switching between lists.
  useEffect(() => {
    setAddText('')
    setAddError('')
  }, [tab])

  const tabs = useMemo(() => LIST_TABS.map((t) => ({
    ...t,
    count: !data ? 0 : t.key === 'rentals'
      ? (data.rentals || []).length
      : ((data.lists && data.lists[t.key] && data.lists[t.key].count) || 0),
  })), [data])

  const addNumbers = async () => {
    const value = addText.trim()
    if (!value) {
      setAddError('Enter at least one phone number.')
      const el = document.getElementById('ac-add')
      if (el) el.focus()
      return
    }
    if (busy) return
    setBusy('add')
    setAddError('')
    try {
      const res = await api.post(`/api/access/${tab}`, { numbers: value })
      const parts = []
      if (res.added && res.added.length) parts.push(`${res.added.length} added`)
      if (res.skipped && res.skipped.length) parts.push(`${res.skipped.length} already present`)
      const label = data.lists[tab].label
      toast(`${label}: ${parts.join(', ') || 'no changes'}`, res.added && res.added.length ? 'ok' : 'info')
      setAddText('')
      await load()
    } catch (err) {
      const msg = (err && err.message) || 'Could not add numbers'
      setAddError(msg)
      toast(msg, 'err')
    } finally {
      setBusy('')
    }
  }

  const removeEntry = async (entry) => {
    if (busy) return
    const list = data.lists[tab]
    const ok = await confirm({
      title: `Remove from ${list.label}?`,
      body: <><span className="mono">{entry}</span> will lose this access level immediately.</>,
      confirmLabel: 'Remove',
      danger: true,
    })
    if (!ok) return
    setBusy(`rm:${entry}`)
    try {
      const res = await api.del(`/api/access/${tab}`, { entry })
      const n = res.removed ? res.removed.length : 0
      toast(n ? `Removed ${n} entr${n === 1 ? 'y' : 'ies'}` : 'Entry was already removed', n ? 'ok' : 'info')
      await load()
    } catch (err) {
      toast((err && err.message) || 'Could not remove entry', 'err')
    } finally {
      setBusy('')
    }
  }

  const addRental = async (e) => {
    e.preventDefault()
    const id = rentalId.trim()
    const duration = rentalDuration.trim()
    if (!id) {
      setRentalError('Enter a group JID or phone number.')
      const el = document.getElementById('ac-rental-id')
      if (el) el.focus()
      return
    }
    if (!duration) {
      setRentalError('Enter a duration like 30d or PERMANENT.')
      const el = document.getElementById('ac-rental-duration')
      if (el) el.focus()
      return
    }
    if (busy) return
    setBusy('rental')
    setRentalError('')
    try {
      const res = await api.post('/api/access/rentals', { id, duration, name: rentalName.trim() })
      const rid = res.rental && res.rental.id ? res.rental.id : id
      toast(res.created ? `Rental added for ${rid}` : `Rental renewed for ${rid}`, 'ok')
      setRentalId('')
      setRentalName('')
      await load()
    } catch (err) {
      const msg = (err && err.message) || 'Could not save the rental'
      setRentalError(msg)
      toast(msg, 'err')
    } finally {
      setBusy('')
    }
  }

  const removeRental = async (id) => {
    if (busy) return
    const ok = await confirm({
      title: 'Remove rental?',
      body: <><span className="mono">{id}</span> will immediately lose rental access. This does not remove the bot from the group.</>,
      confirmLabel: 'Remove rental',
      danger: true,
    })
    if (!ok) return
    setBusy(`rrm:${id}`)
    try {
      const res = await api.del('/api/access/rentals', { id })
      toast(res.removed ? 'Rental removed' : 'Rental was already removed', res.removed ? 'ok' : 'info')
      await load()
    } catch (err) {
      toast((err && err.message) || 'Could not remove the rental', 'err')
    } finally {
      setBusy('')
    }
  }

  if (loading) {
    return (
      <div className="stack">
        <div className="skeleton" style={{ height: 42, maxWidth: 560 }} />
        <div className="grid grid-sidebar">
          <div className="skeleton" style={{ height: 320 }} />
          <div className="skeleton" style={{ height: 320 }} />
        </div>
      </div>
    )
  }

  if (loadError || !data) {
    return (
      <Card>
        <NoteBox tone="bad" icon="alert">
          <strong>Could not load access lists.</strong> {loadError || 'Unknown error'}
          <div style={{ marginTop: 12 }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => { setLoadError(''); setLoading(true); load().catch((err) => setLoadError(err.message || 'Could not load access lists')).finally(() => setLoading(false)) }}
            >
              Try again
            </button>
          </div>
        </NoteBox>
      </Card>
    )
  }

  const renderListPanel = () => {
    const list = data.lists[tab]
    if (!list) return null
    const entries = list.entries || []
    const addBusy = busy === 'add'
    return (
      <div className="grid grid-sidebar ac-layout">
        <Card>
          <CardHead icon="users" title={list.label} subtitle={list.description}>
            <Chip tone="info">{fmtNum(entries.length)} entr{entries.length === 1 ? 'y' : 'ies'}</Chip>
          </CardHead>
          <NoteBox className="ac-note">
            Stored in <code className="mono">database/{list.file}</code> as {list.format === 'jid' ? <>WhatsApp JIDs (<code className="mono">digits@s.whatsapp.net</code>)</> : 'raw phone digits'}. Changes apply live.
          </NoteBox>
          {entries.length ? (
            <div className="entry-list">
              {entries.map((entry, i) => (
                <div className="entry-item" key={entry}>
                  <span className="idx">{i + 1}</span>
                  <span className="val mono" title={entry}>{entry}</span>
                  <IconButton
                    icon="trash"
                    size={14}
                    className="entry-remove"
                    label={`Remove ${entry}`}
                    title={`Remove ${entry}`}
                    disabled={Boolean(busy)}
                    onClick={() => removeEntry(entry)}
                  />
                </div>
              ))}
            </div>
          ) : (
            <EmptyState icon="users" title="No entries yet">Add a number on the right to grant access.</EmptyState>
          )}
        </Card>

        <Card>
          <CardHead icon="plus" title="Add numbers" subtitle="Separate multiple numbers with commas, spaces or new lines" />
          <div className="field">
            <label htmlFor="ac-add">Phone number(s) <span className="hint">8–16 digits with country code</span></label>
            <textarea
              className={`textarea mono ${addError ? 'invalid' : ''}`}
              id="ac-add"
              rows={4}
              placeholder="6281234567890"
              spellCheck="false"
              value={addText}
              onChange={(e) => { setAddText(e.target.value); if (addError) setAddError('') }}
            />
            <div className="desc">
              {list.format === 'jid' ? 'The @s.whatsapp.net suffix is added automatically.' : 'Digits only — no + or spaces needed.'}
            </div>
            {addError ? <div className="field-error" role="alert" style={{ display: 'block' }}>{addError}</div> : null}
          </div>
          <div className="ac-add-row">
            <button type="button" className="btn btn-primary" id="ac-add-btn" onClick={addNumbers} disabled={Boolean(busy)}>
              {addBusy ? <Spinner size={14} /> : <Icon name="plus" size={14} />}
              {addBusy ? 'Adding…' : `Add to ${list.label}`}
            </button>
          </div>
        </Card>
      </div>
    )
  }

  const renderRentalsPanel = () => {
    const rentals = data.rentals || []
    const rentalBusy = busy === 'rental'
    return (
      <div className="grid grid-sidebar ac-layout">
        <Card>
          <CardHead icon="clock" title="Group rentals" subtitle="Groups allowed to use rental-only features until their expiry">
            <Chip tone="info">{fmtNum(rentals.length)} rental{rentals.length === 1 ? '' : 's'}</Chip>
          </CardHead>
          <NoteBox className="ac-note">
            Stored in <code className="mono">database/sewa.json</code> — the same list used by the bot&apos;s <code className="mono">addsewa</code> and <code className="mono">delsewa</code> commands.
          </NoteBox>
          {rentals.length ? (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Target</th>
                    <th>Status</th>
                    <th>Expires</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {rentals.map((r) => {
                    const rowBusy = busy === `rrm:${r.id}`
                    return (
                      <tr key={r.id}>
                        <td className="mono small break">
                          {r.id}
                          {r.name ? <div className="rental-name">{r.name}</div> : null}
                        </td>
                        <td>
                          {r.permanent
                            ? <Chip tone="info">Permanent</Chip>
                            : r.active
                              ? <Chip tone="ok">Active</Chip>
                              : <Chip tone="bad">Expired</Chip>}
                        </td>
                        <td className="small">
                          {r.permanent ? 'Never expires' : (
                            <>
                              {fmtDateTime(r.expiresAt)}
                              <div className="faint">
                                {r.active ? `${fmtDuration(r.remainingMs)} left` : `ended ${relTime(r.expiresAt)}`}
                              </div>
                            </>
                          )}
                        </td>
                        <td className="right">
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            data-remove-rental={r.id}
                            disabled={Boolean(busy)}
                            onClick={() => removeRental(r.id)}
                          >
                            {rowBusy ? <Spinner size={13} /> : <Icon name="trash" size={13} />} Remove
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState icon="clock" title="No rentals yet">Add a group JID or phone number with a duration on the right.</EmptyState>
          )}
        </Card>

        <Card>
          <CardHead icon="plus" title="Add or renew rental" subtitle="Existing targets get their expiry updated" />
          <form className="stack ac-rental-form" onSubmit={addRental} noValidate>
            <div className="field">
              <label htmlFor="ac-rental-id">Group JID or number</label>
              <input
                className={`input mono ${rentalError ? 'invalid' : ''}`}
                id="ac-rental-id"
                type="text"
                placeholder="120363…@g.us or 6281234567890"
                spellCheck="false"
                autoComplete="off"
                value={rentalId}
                onChange={(e) => { setRentalId(e.target.value); if (rentalError) setRentalError('') }}
              />
            </div>
            <div className="field">
              <label htmlFor="ac-rental-duration">Duration <span className="hint">30m · 12h · 7d · 1y · PERMANENT</span></label>
              <input
                className="input mono"
                id="ac-rental-duration"
                type="text"
                list="rental-durations"
                placeholder="30d"
                spellCheck="false"
                autoComplete="off"
                value={rentalDuration}
                onChange={(e) => setRentalDuration(e.target.value)}
              />
              <datalist id="rental-durations">
                <option value="1h" />
                <option value="12h" />
                <option value="1d" />
                <option value="7d" />
                <option value="30d" />
                <option value="1y" />
                <option value="PERMANENT" />
              </datalist>
            </div>
            <div className="field">
              <label htmlFor="ac-rental-name">Label <span className="hint">optional</span></label>
              <input
                className="input"
                id="ac-rental-name"
                type="text"
                placeholder="e.g. VIP reseller group"
                maxLength={80}
                value={rentalName}
                onChange={(e) => setRentalName(e.target.value)}
              />
            </div>
            {rentalError ? <div className="field-error" role="alert" style={{ display: 'block' }}>{rentalError}</div> : null}
            <button type="submit" className="btn btn-primary" id="ac-rental-add" disabled={Boolean(busy)}>
              {rentalBusy ? <Spinner size={14} /> : <Icon name="plus" size={14} />}
              {rentalBusy ? 'Saving…' : 'Add rental'}
            </button>
          </form>
        </Card>
      </div>
    )
  }

  return (
    <div className="stack ac-view">
      <SegTabs ariaLabel="Access lists" value={tab} onChange={setTab} tabs={tabs} className="ac-tabs" />
      {tab === 'rentals' ? renderRentalsPanel() : renderListPanel()}
    </div>
  )
}
