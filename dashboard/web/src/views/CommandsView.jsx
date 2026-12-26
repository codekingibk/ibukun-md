import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, qs } from '../lib/api.js'
import { useToast } from '../lib/context.jsx'
import { copyText, fmtDateTime, fmtNum } from '../lib/format.js'
import { Icon } from '../components/Icons.jsx'
import { Card, CardHead, Chip, EmptyState, NoteBox } from '../components/ui.jsx'

const FLAG_LABELS = { owner: 'Owner', admin: 'Admin', group: 'Group', premium: 'Premium', botAdmin: 'Bot admin' }
const PAGE_LIMIT = 60
const SEARCH_DEBOUNCE = 240

export function CommandsView() {
  const toast = useToast()
  const [meta, setMeta] = useState(null)
  const [metaError, setMetaError] = useState('')
  const [q, setQ] = useState('')
  const [dq, setDq] = useState('')
  const [category, setCategory] = useState('')
  const [flag, setFlag] = useState('')
  const [page, setPage] = useState(1)
  const [res, setRes] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadTick, setReloadTick] = useState(0)
  const firstLoad = useRef(true)

  // Load catalog metadata once.
  useEffect(() => {
    let alive = true
    api.get('/api/commands/meta').then((m) => {
      if (alive) setMeta(m)
    }).catch((err) => {
      if (alive) setMetaError((err && err.message) || 'Could not load the command catalog')
    })
    return () => { alive = false }
  }, [])

  // Debounce the free-text search and return to page 1 while typing.
  useEffect(() => {
    const t = setTimeout(() => {
      setDq(q.trim())
      setPage(1)
    }, SEARCH_DEBOUNCE)
    return () => clearTimeout(t)
  }, [q])

  // Fetch one page whenever a filter changes.
  useEffect(() => {
    let alive = true
    setLoading(true)
    setError('')
    api.get(`/api/commands${qs({ q: dq, category, flag, page, limit: PAGE_LIMIT })}`)
      .then((data) => {
        if (!alive) return
        setRes(data)
        firstLoad.current = false
        setLoading(false)
        if (data && data.page && data.page !== page) setPage(data.page)
      })
      .catch((err) => {
        if (!alive) return
        setLoading(false)
        setError((err && err.message) || 'Could not load commands')
      })
    return () => { alive = false }
  }, [dq, category, flag, page, reloadTick])

  const resetFilters = useCallback(() => {
    setQ('')
    setDq('')
    setCategory('')
    setFlag('')
    setPage(1)
  }, [])

  const onCategory = (value) => {
    setCategory(value)
    setPage(1)
  }

  const onFlag = (value) => {
    setFlag((cur) => (cur === value ? '' : value))
    setPage(1)
  }

  const onCopy = async (name) => {
    const ok = await copyText(name)
    toast(ok ? `Copied ${name}` : 'Could not copy to clipboard', ok ? 'ok' : 'err', 2200)
  }

  const categories = (meta && meta.categories) || []
  const flags = (meta && meta.flags) || []
  const list = (res && res.commands) || []
  const total = (res && res.total) || 0
  const pageCount = (res && res.totalPages) || 1
  const currentPage = (res && res.page) || 1
  const hasFilters = Boolean(q || dq || category || flag)
  const showingSkeleton = loading && firstLoad.current && !res

  const startIdx = total ? (currentPage - 1) * ((res && res.limit) || PAGE_LIMIT) + 1 : 0
  const endIdx = Math.min(total, startIdx + list.length - 1)

  const metaLine = useMemo(() => {
    if (!meta) return 'Loading command catalog…'
    const bits = [`${fmtNum(meta.total)} commands across ${fmtNum(categories.length)} categories`]
    if (meta.generatedAt) {
      const parsed = Date.parse(meta.generatedAt)
      if (Number.isFinite(parsed)) bits.push(`generated ${fmtDateTime(parsed)}`)
    }
    return bits.join(' · ')
  }, [meta, categories.length])

  return (
    <Card className="cmd-card-wrap">
      <CardHead
        icon="terminal"
        title="Command catalog"
        subtitle={metaLine}
      >
        {meta ? <Chip tone="info">{fmtNum(meta.total)} commands</Chip> : null}
      </CardHead>

      {metaError && !meta ? (
        <NoteBox tone="bad" icon="alert">{metaError}</NoteBox>
      ) : null}

      <div className="toolbar cmd-toolbar">
        <div className="search">
          <Icon name="search" size={16} />
          <input
            className="input"
            id="cmd-q"
            type="search"
            placeholder="Search commands by name or category…"
            autoComplete="off"
            spellCheck="false"
            aria-label="Search commands"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <select
          className="select"
          id="cmd-cat"
          aria-label="Filter by category"
          value={category}
          onChange={(e) => onCategory(e.target.value)}
        >
          <option value="">All categories ({categories.length})</option>
          {categories.map((c) => (
            <option value={c.key} key={c.key}>
              {c.emoji || '•'} {c.title} ({c.count})
            </option>
          ))}
        </select>
      </div>

      <div className="chip-row cmd-flags" role="group" aria-label="Filter by requirement">
        {flags.map((f) => {
          const active = flag === f
          return (
            <button
              key={f}
              type="button"
              className={`filter-chip ${active ? 'active' : ''}`}
              data-flag={f}
              aria-pressed={active ? 'true' : 'false'}
              onClick={() => onFlag(f)}
            >
              {FLAG_LABELS[f] || f}
            </button>
          )
        })}
      </div>

      <div id="cmd-results" className={`cmd-results ${loading && res ? 'is-loading' : ''}`} aria-live="polite" aria-busy={loading ? 'true' : 'false'}>
        {showingSkeleton ? (
          <div className="cmd-grid">
            {Array.from({ length: 12 }).map((_, i) => (
              <div className="skeleton cmd-skeleton" key={i} />
            ))}
          </div>
        ) : error ? (
          <NoteBox tone="bad" icon="alert">
            <div className="note-inline">
              <span>{error}</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setReloadTick((t) => t + 1)}>
                <Icon name="refresh" size={13} /> Retry
              </button>
            </div>
          </NoteBox>
        ) : !total || !list.length ? (
          <EmptyState
            icon="search"
            title="No commands match"
            action={
              hasFilters ? (
                <button type="button" className="btn btn-ghost btn-sm" id="cmd-clear" onClick={resetFilters}>
                  Clear filters
                </button>
              ) : null
            }
          >
            Try another search term or clear the active filters.
          </EmptyState>
        ) : (
          <div className="cmd-grid">
            {list.map((c) => (
              <div className="cmd-card" key={c.name}>
                <div className="cmd-card-top">
                  <span className="cmd-name mono" title={c.name}>{c.name}</span>
                  <button
                    type="button"
                    className="copy-btn"
                    data-copy={c.name}
                    title={`Copy ${c.name}`}
                    aria-label={`Copy ${c.name}`}
                    onClick={() => onCopy(c.name)}
                  >
                    <Icon name="copy" size={14} />
                  </button>
                </div>
                <div className="cmd-cat">
                  <span>{c.emoji || '•'}</span>
                  <span>{c.categoryTitle || c.category}</span>
                </div>
                <div className="cmd-flags-list">
                  {(c.flags || []).map((f) => (
                    <span className={`badge ${f}`} key={f}>{FLAG_LABELS[f] || f}</span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {res && total > 0 && !error ? (
        <div className="pager" id="cmd-pager">
          <span className="pager-info">
            Showing {fmtNum(startIdx)}–{fmtNum(endIdx)} of {fmtNum(total)}
          </span>
          <div className="row pager-controls">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              data-page={currentPage - 1}
              disabled={currentPage <= 1 || loading}
              onClick={() => setPage(Math.max(1, currentPage - 1))}
            >
              <Icon name="chevron-left" size={13} /> Prev
            </button>
            <span className="small muted mono">Page {currentPage} / {pageCount}</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              data-page={currentPage + 1}
              disabled={currentPage >= pageCount || loading}
              onClick={() => setPage(currentPage + 1)}
            >
              Next <Icon name="chevron-right" size={13} />
            </button>
          </div>
        </div>
      ) : null}
    </Card>
  )
}
