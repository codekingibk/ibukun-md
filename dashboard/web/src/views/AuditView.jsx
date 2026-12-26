import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../lib/api.js'
import { useConfirm, useToast } from '../lib/context.jsx'
import { fmtDateTime, fmtNum, relTime } from '../lib/format.js'
import { Icon } from '../components/Icons.jsx'
import { Card, CardHead, Chip, EmptyState, NoteBox, Spinner } from '../components/ui.jsx'

const SEARCH_DEBOUNCE = 140

export function AuditView() {
  const toast = useToast()
  const confirm = useConfirm()
  const [entries, setEntries] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [q, setQ] = useState('')
  const [needle, setNeedle] = useState('')
  const [busy, setBusy] = useState('')

  const reload = useCallback(async () => {
    const res = await api.get('/api/audit?limit=250')
    setEntries((res && res.entries) || [])
    setLoadError('')
    return res
  }, [])

  useEffect(() => {
    let alive = true
    setLoading(true)
    reload().catch((err) => {
      if (alive) setLoadError((err && err.message) || 'Could not load the audit trail')
    }).finally(() => {
      if (alive) setLoading(false)
    })
    return () => { alive = false }
  }, [reload])

  useEffect(() => {
    const t = setTimeout(() => setNeedle(q.trim().toLowerCase()), SEARCH_DEBOUNCE)
    return () => clearTimeout(t)
  }, [q])

  const shown = useMemo(() => {
    if (!needle) return entries
    return entries.filter((e) => `${e.action || ''} ${e.detail || ''} ${e.actor || ''} ${e.ip || ''}`.toLowerCase().includes(needle))
  }, [entries, needle])

  const refresh = async () => {
    if (busy) return
    setBusy('refresh')
    try {
      await reload()
      toast('Audit trail refreshed', 'info', 1800)
    } catch (err) {
      toast((err && err.message) || 'Could not refresh the audit trail', 'err')
    } finally {
      setBusy('')
    }
  }

  const clearTrail = async () => {
    if (busy) return
    if (!entries.length) {
      toast('The audit trail is already empty', 'info')
      return
    }
    const ok = await confirm({
      title: 'Clear the audit trail?',
      body: <>All <strong>{fmtNum(entries.length)}</strong> recorded entries will be permanently removed. A single <span className="mono">audit.clear</span> entry recording this action is kept.</>,
      confirmLabel: 'Clear audit trail',
      danger: true,
    })
    if (!ok) return
    setBusy('clear')
    try {
      await api.del('/api/audit')
      await reload()
      toast('Audit trail cleared', 'ok')
    } catch (err) {
      toast((err && err.message) || 'Could not clear the audit trail', 'err')
    } finally {
      setBusy('')
    }
  }

  const shownQuery = q.trim()

  return (
    <Card className="audit-card">
      <CardHead
        icon="shield"
        title="Audit trail"
        subtitle={<span>Newest first · stored locally in <code className="mono">database/dashboard/audit.json</code></span>}
      >
        <div className="row audit-head-actions">
          <Chip tone="info">{fmtNum(shown.length)}{needle ? ` of ${fmtNum(entries.length)}` : ''} entr{shown.length === 1 ? 'y' : 'ies'}</Chip>
          <button type="button" className="btn btn-ghost btn-sm" id="au-refresh" onClick={refresh} disabled={Boolean(busy) || loading}>
            {busy === 'refresh' ? <Spinner size={13} /> : <Icon name="refresh" size={13} />} Refresh
          </button>
          <button type="button" className="btn btn-ghost btn-sm" id="au-clear" onClick={clearTrail} disabled={Boolean(busy) || loading}>
            {busy === 'clear' ? <Spinner size={13} /> : <Icon name="trash" size={13} />} Clear
          </button>
        </div>
      </CardHead>

      <div className="toolbar audit-toolbar">
        <div className="search">
          <Icon name="search" size={16} />
          <input
            className="input"
            id="au-q"
            type="search"
            placeholder="Search action, detail, actor or IP…"
            autoComplete="off"
            spellCheck="false"
            aria-label="Search audit entries"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
      </div>

      <div id="au-list" className="audit-list" aria-live="polite">
        {loading ? (
          <div className="stack">
            {[0, 1, 2, 3, 4].map((i) => <div className="skeleton" style={{ height: 52 }} key={i} />)}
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
        ) : !entries.length ? (
          <EmptyState icon="shield" title="No activity recorded">
            Privileged dashboard actions will appear here as they happen.
          </EmptyState>
        ) : !shown.length ? (
          <EmptyState icon="search" title={`No entries match “${shownQuery}”`}>
            Try a different action, actor or detail.
          </EmptyState>
        ) : (
          shown.map((a, i) => (
            <div className="audit-row" key={`${a.ts}-${a.action}-${i}`}>
              <span className="audit-action">{a.action || 'unknown'}</span>
              <div className="audit-main">
                <div className="audit-detail">{a.detail || '—'}</div>
                <div className="faint small break">
                  {a.actor || 'system'}{a.ip ? ` · ${a.ip}` : ''} · {relTime(a.ts)}
                </div>
              </div>
              <span className="audit-time hide-sm" title={fmtDateTime(a.ts)}>{fmtDateTime(a.ts)}</span>
            </div>
          ))
        )}
      </div>
    </Card>
  )
}
