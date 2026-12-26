import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../lib/api.js'
import { useConfirm, useToast } from '../lib/context.jsx'
import { fmtBytes, fmtDateTime, fmtNum, relTime } from '../lib/format.js'
import { Icon } from '../components/Icons.jsx'
import { Card, CardHead, Chip, EmptyState, NoteBox, Spinner } from '../components/ui.jsx'

export function BackupsView() {
  const toast = useToast()
  const confirm = useConfirm()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState('')

  const load = useCallback(async () => {
    const res = await api.get('/api/backups')
    setData(res)
    return res
  }, [])

  useEffect(() => {
    let alive = true
    setLoading(true)
    load().catch((err) => {
      if (alive) setLoadError((err && err.message) || 'Could not load backups')
    }).finally(() => {
      if (alive) setLoading(false)
    })
    return () => { alive = false }
  }, [load])

  const backups = useMemo(() => (data && Array.isArray(data.backups) ? data.backups : []), [data])
  const maxBackups = (data && data.maxBackups) || 25

  const findBackup = useCallback((id) => backups.find((b) => b.id === id) || null, [backups])

  const createBackup = async (e) => {
    e.preventDefault()
    if (busy) return
    setBusy('create')
    try {
      const res = await api.post('/api/backups', { note: note.trim() })
      const b = (res && res.backup) || {}
      setNote('')
      toast(`Backup ${b.id || ''} created · ${fmtNum((b.files || []).length)} files`, 'ok')
      await load()
    } catch (err) {
      toast((err && err.message) || 'Could not create the backup', 'err')
    } finally {
      setBusy('')
    }
  }

  const refresh = async () => {
    if (busy) return
    setBusy('refresh')
    try {
      await load()
      toast('Backup list refreshed', 'info', 1800)
    } catch (err) {
      toast((err && err.message) || 'Could not refresh backups', 'err')
    } finally {
      setBusy('')
    }
  }

  const restoreBackup = async (id) => {
    if (busy) return
    const b = findBackup(id)
    const when = b ? `${fmtDateTime(b.createdAt)} · ${relTime(b.createdAt)}` : 'unknown time'
    const ok = await confirm({
      title: 'Restore this backup?',
      body: (
        <>
          Live database files will be overwritten with <span className="mono">{id}</span> from {when}.
          <br /><br />
          A safety snapshot of the current data is taken first, so this restore can be undone. Restart the bot afterwards if it is running so it reloads the restored data.
        </>
      ),
      confirmLabel: 'Restore now',
      danger: true,
    })
    if (!ok) return
    setBusy(`restore:${id}`)
    try {
      const res = await api.post(`/api/backups/${encodeURIComponent(id)}/restore`, {})
      const n = Array.isArray(res.restored) ? res.restored.length : 0
      toast(`Restored ${fmtNum(n)} file${n === 1 ? '' : 's'} from ${id}`, 'ok', 5200)
      await load()
    } catch (err) {
      toast((err && err.message) || 'Could not restore the backup', 'err', 5200)
    } finally {
      setBusy('')
    }
  }

  const deleteBackup = async (id) => {
    if (busy) return
    const b = findBackup(id)
    const ok = await confirm({
      title: 'Delete this backup?',
      body: <>Snapshot <span className="mono">{id}</span>{b ? ` from ${relTime(b.createdAt)}` : ''} will be permanently removed. This cannot be undone.</>,
      confirmLabel: 'Delete backup',
      danger: true,
    })
    if (!ok) return
    setBusy(`delete:${id}`)
    try {
      await api.del(`/api/backups/${encodeURIComponent(id)}`)
      toast(`Deleted backup ${id}`, 'ok')
      await load()
    } catch (err) {
      toast((err && err.message) || 'Could not delete the backup', 'err')
    } finally {
      setBusy('')
    }
  }

  const creating = busy === 'create'
  const refreshing = busy === 'refresh'

  return (
    <div className="stack bk-view">
      <Card>
        <CardHead
          icon="archive"
          title="Create a snapshot"
          subtitle="Copies the bot's runtime JSON databases into a timestamped backup folder"
        >
          {data ? <Chip tone="info">{fmtNum(backups.length)} snapshot{backups.length === 1 ? '' : 's'} · max {fmtNum(maxBackups)}</Chip> : null}
        </CardHead>
        <form id="bk-form" className="row bk-form" onSubmit={createBackup} noValidate>
          <div className="field bk-note-field">
            <label htmlFor="bk-note">Note <span className="hint">optional · shown in the list</span></label>
            <input
              className="input"
              id="bk-note"
              type="text"
              maxLength={200}
              placeholder="e.g. before installing new plugins"
              autoComplete="off"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <button type="submit" className="btn btn-primary" id="bk-create" disabled={Boolean(busy)}>
            {creating ? <Spinner size={14} /> : <Icon name="plus" size={14} />} {creating ? 'Creating…' : 'Create backup'}
          </button>
        </form>
        <div className="desc bk-desc">
          Up to {fmtNum(maxBackups)} snapshots are kept — older ones are pruned automatically. Restoring overwrites the live database files and first takes a safety snapshot of the current data, so a restore can be undone.
        </div>
      </Card>

      <Card>
        <CardHead
          icon="database"
          title="Saved backups"
          subtitle={<span>Stored under <code className="mono">database/backups/&lt;id&gt;</code></span>}
        >
          <button type="button" className="btn btn-ghost btn-sm" id="bk-refresh" onClick={refresh} disabled={Boolean(busy) || loading}>
            {refreshing ? <Spinner size={13} /> : <Icon name="refresh" size={13} />} Refresh
          </button>
        </CardHead>

        {loading ? (
          <div className="stack">
            {[0, 1, 2].map((i) => <div className="skeleton" style={{ height: 74 }} key={i} />)}
          </div>
        ) : loadError ? (
          <NoteBox tone="bad" icon="alert">
            <div className="note-inline">
              <span>{loadError}</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={refresh}>
                <Icon name="refresh" size={13} /> Retry
              </button>
            </div>
          </NoteBox>
        ) : !backups.length ? (
          <EmptyState icon="archive" title="No backups yet">
            Create your first snapshot above before making big configuration changes.
          </EmptyState>
        ) : (
          <div id="bk-list" className="backup-list" aria-live="polite">
            {backups.map((b) => {
              const files = Array.isArray(b.files) ? b.files : []
              const fileCount = Number(b.fileCount || files.length)
              const names = files.map((f) => f.name)
              const shown = names.slice(0, 8).join(', ') + (names.length > 8 ? ` +${names.length - 8} more` : '')
              const restoring = busy === `restore:${b.id}`
              const deleting = busy === `delete:${b.id}`
              return (
                <div className="backup-card" key={b.id}>
                  <div className="backup-main">
                    <div className="backup-title">
                      <Icon name="archive" size={14} />
                      <span className="mono">{b.id}</span>
                      {b.note ? <span className="badge">{b.note}</span> : null}
                    </div>
                    <div className="backup-meta">
                      <span><Icon name="clock" size={12} />{fmtDateTime(b.createdAt)} · {relTime(b.createdAt)}</span>
                      <span><Icon name="user" size={12} />{b.actor || 'system'}</span>
                      <span><Icon name="file" size={12} />{fmtNum(fileCount)} file{fileCount === 1 ? '' : 's'} · {fmtBytes(b.sizeBytes || b.totalBytes || 0)}</span>
                    </div>
                    {shown ? <div className="small faint mono break backup-files" title={names.join(', ')}>{shown}</div> : null}
                  </div>
                  <div className="backup-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      data-bk-restore={b.id}
                      disabled={Boolean(busy)}
                      onClick={() => restoreBackup(b.id)}
                    >
                      {restoring ? <Spinner size={13} /> : <Icon name="restore" size={13} />} Restore
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      data-bk-delete={b.id}
                      disabled={Boolean(busy)}
                      onClick={() => deleteBackup(b.id)}
                    >
                      {deleting ? <Spinner size={13} /> : <Icon name="trash" size={13} />} Delete
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </Card>
    </div>
  )
}
