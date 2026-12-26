import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import { useConfirm, useToast } from '../lib/context.jsx'
import { onLogEvent } from '../lib/logBus.js'
import { fmtNum } from '../lib/format.js'
import { Icon } from '../components/Icons.jsx'
import { Card, CardHead, Chip, EmptyState, LogLine, Spinner, Switch } from '../components/ui.jsx'

const LOG_LEVELS = [
  { key: 'all', label: 'All' },
  { key: 'info', label: 'Info' },
  { key: 'success', label: 'Success' },
  { key: 'warn', label: 'Warn' },
  { key: 'error', label: 'Error' },
  { key: 'debug', label: 'Debug' },
]
const LOG_MAX_ENTRIES = 3000
const RENDER_INTERVAL = 80

export function LogsView() {
  const toast = useToast()
  const confirm = useConfirm()
  const entriesRef = useRef([])
  const seenRef = useRef(new Set())
  const winRef = useRef(null)
  const renderTimerRef = useRef(null)
  const aliveRef = useRef(true)

  const [version, setVersion] = useState(0)
  const [level, setLevel] = useState('all')
  const [q, setQ] = useState('')
  const [follow, setFollow] = useState(true)
  const [clearing, setClearing] = useState(false)

  const flushNow = useCallback(() => {
    if (!aliveRef.current) return
    setVersion((v) => v + 1)
  }, [])

  const scheduleRender = useCallback(() => {
    if (renderTimerRef.current) return
    renderTimerRef.current = setTimeout(() => {
      renderTimerRef.current = null
      setVersion((v) => v + 1)
    }, RENDER_INTERVAL)
  }, [])

  const addEntries = useCallback((list) => {
    let added = false
    const entries = entriesRef.current
    const seen = seenRef.current
    for (const raw of list || []) {
      if (!raw || raw.id == null) continue
      if (seen.has(raw.id)) continue
      seen.add(raw.id)
      entries.push({
        id: raw.id,
        ts: Number(raw.ts) || Date.now(),
        level: String(raw.level || 'info').toLowerCase(),
        source: String(raw.source || 'bot').toLowerCase(),
        text: raw.text != null ? String(raw.text) : '',
      })
      added = true
    }
    if (!added) return false
    entries.sort((a, b) => (a.ts - b.ts) || (a.id - b.id))
    if (entries.length > LOG_MAX_ENTRIES) {
      entries.splice(0, entries.length - LOG_MAX_ENTRIES)
      seenRef.current = new Set(entries.map((e) => e.id))
    }
    return true
  }, [])

  // Initial buffer + live socket feed (snapshots and single lines).
  useEffect(() => {
    aliveRef.current = true
    const off = onLogEvent((type, payload) => {
      if (type === 'snapshot') {
        if (addEntries(payload)) scheduleRender()
      } else if (type === 'log') {
        if (addEntries([payload])) scheduleRender()
      }
    })
    api.get('/api/logs?limit=500').then((res) => {
      if (!aliveRef.current) return
      if (addEntries((res && res.logs) || [])) scheduleRender()
    }).catch((err) => {
      if (aliveRef.current) toast((err && err.message) || 'Could not load the log buffer', 'err')
    })
    return () => {
      aliveRef.current = false
      off()
      if (renderTimerRef.current) {
        clearTimeout(renderTimerRef.current)
        renderTimerRef.current = null
      }
    }
  }, [addEntries, scheduleRender, toast])

  const entries = entriesRef.current
  const needle = q.trim().toLowerCase()

  const visible = useMemo(() => {
    void version
    const list = entriesRef.current
    if (!needle && level === 'all') return list
    return list.filter((e) => {
      if (level !== 'all' && e.level !== level) return false
      if (needle) {
        const hay = `${e.text || ''} ${e.source || ''} ${e.level || ''}`.toLowerCase()
        if (!hay.includes(needle)) return false
      }
      return true
    })
  }, [version, level, needle])

  // Keep the newest line in view while following.
  useEffect(() => {
    const el = winRef.current
    if (!el) return
    if (follow) el.scrollTop = el.scrollHeight
  }, [version, follow, level, needle])

  const changeLevel = (next) => {
    setLevel(next)
    if (!follow && winRef.current) winRef.current.scrollTop = 0
  }

  const changeQuery = (value) => {
    setQ(value)
    if (!follow && winRef.current) winRef.current.scrollTop = 0
  }

  const resetFilters = () => {
    setLevel('all')
    setQ('')
    if (winRef.current) winRef.current.scrollTop = 0
  }

  const clearLogs = async () => {
    if (clearing) return
    const count = entriesRef.current.length
    if (!count) {
      toast('The log buffer is already empty', 'info')
      return
    }
    const ok = await confirm({
      title: 'Clear the log buffer?',
      body: <>All <strong>{fmtNum(count)}</strong> buffered lines will be removed for everyone watching the dashboard. The bot keeps running and new output still streams in.</>,
      confirmLabel: 'Clear logs',
      danger: true,
    })
    if (!ok) return
    setClearing(true)
    try {
      await api.del('/api/logs')
      entriesRef.current = []
      seenRef.current = new Set()
      flushNow()
      toast('Log buffer cleared', 'ok')
    } catch (err) {
      toast((err && err.message) || 'Could not clear the log buffer', 'err')
    } finally {
      setClearing(false)
    }
  }

  const totalCount = entries.length
  const shownCount = visible.length
  const suffix = shownCount === totalCount ? '' : ` of ${fmtNum(totalCount)}`
  const summary = []
  summary.push(`${fmtNum(shownCount)} shown`)
  summary.push(`${fmtNum(totalCount)} buffered`)
  if (level !== 'all') summary.push(`level: ${level}`)
  if (needle) summary.push(`search: “${needle}”`)

  return (
    <Card className="logs-card">
      <CardHead
        icon="activity"
        title="Log stream"
        subtitle="Bot output, control events and dashboard messages — newest at the bottom"
      >
        <Chip tone="info">{fmtNum(shownCount)}{suffix} line{totalCount === 1 ? '' : 's'}</Chip>
      </CardHead>

      <div className="log-toolbar">
        <div className="search log-search">
          <Icon name="search" size={16} />
          <input
            className="input"
            id="lg-q"
            type="search"
            placeholder="Filter lines by text…"
            autoComplete="off"
            spellCheck="false"
            aria-label="Filter log lines"
            value={q}
            onChange={(e) => changeQuery(e.target.value)}
          />
        </div>
        <div className="chip-row log-levels" role="group" aria-label="Filter by level">
          {LOG_LEVELS.map((l) => {
            const active = level === l.key
            return (
              <button
                key={l.key}
                type="button"
                className={`filter-chip ${active ? 'active' : ''}`}
                data-level={l.key}
                aria-pressed={active ? 'true' : 'false'}
                onClick={() => changeLevel(l.key)}
              >
                {l.label}
              </button>
            )
          })}
        </div>
        <div className="follow-toggle" title="Keep the newest line in view">
          <Switch checked={follow} onChange={setFollow} label="Auto-scroll to newest lines" />
          <span className="small muted">Follow</span>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" id="lg-clear" onClick={clearLogs} disabled={clearing}>
          {clearing ? <Spinner size={13} /> : <Icon name="trash" size={13} />} Clear
        </button>
      </div>

      <div id="lg-window" ref={winRef} className="log-window" role="log" aria-live="off" tabIndex={0}>
        {!totalCount ? (
          <div className="log-empty">
            <Icon name="activity" size={24} />
            <strong>No log lines yet</strong>
            <span>Start the bot or trigger an action and output will stream in here live.</span>
          </div>
        ) : !shownCount ? (
          <div className="log-empty">
            <Icon name="search" size={24} />
            <strong>No lines match the current filters</strong>
            <span>
              {level !== 'all' ? `Level: ${level}` : ''}
              {level !== 'all' && needle ? ' · ' : ''}
              {needle ? `Search: “${needle}”` : ''}
            </span>
            <button type="button" className="btn btn-ghost btn-sm" id="lg-reset" onClick={resetFilters} style={{ marginTop: 10 }}>
              Reset filters
            </button>
          </div>
        ) : (
          visible.map((entry) => <LogLine key={entry.id} entry={entry} />)
        )}
      </div>

      <div className="row-between log-foot">
        <span className="small muted" id="lg-visible">{totalCount ? summary.join(' · ') : 'Waiting for output…'}</span>
        <span className="small faint">Levels update live over the socket · retention is set in Configuration</span>
      </div>
    </Card>
  )
}
