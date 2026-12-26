import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../lib/api.js'
import { useApp, useConfirm, useToast } from '../lib/context.jsx'
import { JID_RE, fmtDuration, fmtNum, fmtTime } from '../lib/format.js'
import { Icon } from '../components/Icons.jsx'
import { Card, CardHead, Chip, EmptyState, NoteBox, SegTabs, Spinner } from '../components/ui.jsx'

const TARGET_MODES = [
  { key: 'all', icon: 'globe', title: 'All groups', sub: 'Every group the bot has joined' },
  { key: 'selected', icon: 'check', title: 'Selected groups', sub: 'Pick from the live group list' },
  { key: 'custom', icon: 'terminal', title: 'Custom list', sub: 'Phone numbers or JIDs' },
]

const parseCustom = (raw) => String(raw || '').split(/[\s,;]+/).map((t) => t.trim()).filter(Boolean)

export function BroadcastView() {
  const { bot, setBot, navigate, toast } = useApp()
  const confirm = useConfirm()
  const [tab, setTab] = useState('broadcast')

  // Broadcast state
  const [targetMode, setTargetMode] = useState('all')
  const [groups, setGroups] = useState([])
  const [selected, setSelected] = useState(() => new Set())
  const [groupsLoading, setGroupsLoading] = useState(false)
  const [groupsTried, setGroupsTried] = useState(false)
  const [groupsError, setGroupsError] = useState('')
  const [custom, setCustom] = useState('')
  const [text, setText] = useState('')
  const [delayMs, setDelayMs] = useState(1200)
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState(null)
  const [resultError, setResultError] = useState('')

  // Single message state
  const [singleJid, setSingleJid] = useState('')
  const [singleText, setSingleText] = useState('')
  const [sendingSingle, setSendingSingle] = useState(false)
  const [sends, setSends] = useState([])

  const connected = Boolean(bot && bot.connected)

  useEffect(() => {
    if (!bot) {
      api.get('/api/bot/status').then((res) => { if (res && res.bot) setBot(res.bot) }).catch(() => {})
    }
  }, [bot, setBot])

  const loadGroups = useCallback(async (force = false) => {
    if (groupsLoading) return
    if (groupsTried && !force) return
    setGroupsTried(true)
    setGroupsLoading(true)
    setGroupsError('')
    try {
      const res = await api.get('/api/bot/groups')
      const list = Array.isArray(res.groups) ? res.groups : []
      setGroups(list)
      const ids = new Set(list.map((g) => g.id))
      setSelected((cur) => new Set([...cur].filter((id) => ids.has(id))))
    } catch (err) {
      setGroupsError((err && err.message) || 'Could not load groups')
    } finally {
      setGroupsLoading(false)
    }
  }, [groupsLoading, groupsTried])

  // Auto-load groups the first time the Selected mode is opened while connected.
  useEffect(() => {
    if (connected && targetMode === 'selected' && !groupsTried && !groupsLoading) loadGroups(false)
  }, [connected, targetMode, groupsTried, groupsLoading, loadGroups])

  // Reset cached groups if the bot disconnects so a reconnect refreshes them.
  useEffect(() => {
    if (!connected) {
      setGroupsTried(false)
      setGroups([])
      setSelected(new Set())
    }
  }, [connected])

  const tokens = useMemo(() => parseCustom(custom), [custom])

  const estimate = useMemo(() => {
    const dText = `${(delayMs / 1000).toFixed(1)} s`
    if (targetMode === 'all') return `All groups · ${dText} between sends`
    if (targetMode === 'selected') {
      const n = selected.size
      return n ? `${n} group${n === 1 ? '' : 's'} · ≈ ${fmtDuration(Math.max(0, n - 1) * delayMs)} total` : 'No groups selected'
    }
    const n = tokens.length
    return n ? `${n} recipient${n === 1 ? '' : 's'} · ≈ ${fmtDuration(Math.max(0, n - 1) * delayMs)} total` : 'No recipients yet'
  }, [targetMode, selected, tokens, delayMs])

  const resolveTargets = () => {
    if (targetMode === 'all') return { targets: 'groups', label: 'All groups' }
    if (targetMode === 'selected') {
      if (!selected.size) throw new Error('Pick at least one group, or switch to All groups.')
      return { targets: [...selected], label: `${selected.size} selected group${selected.size === 1 ? '' : 's'}` }
    }
    const unique = [...new Set(tokens)]
    if (!unique.length) throw new Error('Add at least one recipient to the custom list.')
    if (unique.length > 100) throw new Error('Custom broadcasts support up to 100 targets.')
    return { targets: unique, label: `${unique.length} custom recipient${unique.length === 1 ? '' : 's'}` }
  }

  const sendBroadcast = async () => {
    if (sending) return
    if (!connected) {
      toast('Connect the bot first', 'err')
      return
    }
    if (!text.trim()) {
      toast('Write a message first', 'err')
      const el = document.getElementById('bc-text')
      if (el) el.focus()
      return
    }
    let resolved
    try {
      resolved = resolveTargets()
    } catch (err) {
      toast(err.message, 'err')
      return
    }
    const preview = text.length > 160 ? `${text.slice(0, 160)}…` : text
    const ok = await confirm({
      title: 'Send broadcast?',
      body: (
        <>
          <strong>{resolved.label}</strong> will receive this message, {(delayMs / 1000).toFixed(1)} s apart. Delivery can take a while — keep the dashboard open.
          <div className="confirm-preview">{preview}</div>
        </>
      ),
      confirmLabel: 'Send broadcast',
    })
    if (!ok) return
    setSending(true)
    setResultError('')
    setResult(null)
    try {
      const data = await api.post('/api/bot/broadcast', { text, targets: resolved.targets, delayMs })
      setResult({ ...data, at: Date.now() })
      toast(`Broadcast finished: ${fmtNum(data.sent || 0)} sent, ${fmtNum(data.failed || 0)} failed`, (data.failed || 0) > 0 ? 'info' : 'ok', 5200)
    } catch (err) {
      const message = (err && err.message) || 'Broadcast failed'
      setResultError(message)
      toast(message, 'err', 5200)
    } finally {
      setSending(false)
    }
  }

  const singleTargetJid = useMemo(() => {
    let jid = singleJid.trim()
    if (/^[0-9]{8,16}$/.test(jid)) jid = `${jid}@s.whatsapp.net`
    return jid
  }, [singleJid])

  const sendSingle = async () => {
    if (sendingSingle) return
    if (!connected) {
      toast('Connect the bot first', 'err')
      return
    }
    const jid = singleTargetJid
    if (!JID_RE.test(jid)) {
      toast('Recipient must be a phone number (8–16 digits) or a full JID like 1203…@g.us', 'err')
      const el = document.getElementById('sg-jid')
      if (el) el.focus()
      return
    }
    if (!singleText.trim()) {
      toast('Write a message first', 'err')
      const el = document.getElementById('sg-text')
      if (el) el.focus()
      return
    }
    setSendingSingle(true)
    try {
      const data = await api.post('/api/bot/send', { jid, text: singleText })
      setSends((list) => [{
        jid,
        preview: singleText.length > 140 ? `${singleText.slice(0, 140)}…` : singleText,
        id: (data && data.id) || '',
        ts: Date.now(),
      }, ...list].slice(0, 20))
      setSingleText('')
      toast(`Message sent to ${jid}`, 'ok')
    } catch (err) {
      toast((err && err.message) || 'Could not send the message', 'err')
    } finally {
      setSendingSingle(false)
    }
  }

  const toggleGroup = (id) => {
    setSelected((cur) => {
      const next = new Set(cur)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const renderResult = () => {
    if (sending) {
      return (
        <div className="sending-row">
          <Spinner size={20} />
          <span>Sending broadcast… keep this tab open until it finishes.</span>
        </div>
      )
    }
    if (resultError) return <NoteBox tone="bad" icon="alert">{resultError}</NoteBox>
    if (!result) {
      return <EmptyState icon="send" title="Nothing sent yet">Results appear here after a broadcast.</EmptyState>
    }
    const sent = Number(result.sent) || 0
    const failed = Number(result.failed) || 0
    const total = Number(result.total) || 0
    const rows = result.results || []
    return (
      <div className="result-wrap">
        <div className="result-chips">
          <Chip tone="ok">{fmtNum(sent)} sent</Chip>
          <Chip tone={failed ? 'bad' : ''}>{fmtNum(failed)} failed</Chip>
          <Chip tone="info">{fmtNum(total)} total</Chip>
          {result.at ? <span className="small muted">finished at {fmtTime(result.at)}</span> : null}
        </div>
        <div className="result-list">
          {rows.length ? rows.map((r, i) => {
            const ok = r.ok !== false
            return (
              <div className={`result-row ${ok ? 'ok' : 'fail'}`} key={`${r.jid || r.to || r.target || i}-${i}`}>
                <span className="result-state"><Icon name={ok ? 'check' : 'x'} size={14} /></span>
                <span className="result-jid mono">{r.jid || r.to || r.target || '—'}</span>
                <span className="result-detail">{ok ? (r.id ? `sent · ${r.id}` : 'sent') : (r.error || 'failed')}</span>
              </div>
            )
          }) : <EmptyState icon="info" title="No delivery rows returned" />}
        </div>
      </div>
    )
  }

  return (
    <div className="stack">
      <SegTabs
        ariaLabel="Messaging mode"
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'broadcast', label: 'Broadcast', icon: 'megaphone' },
          { key: 'single', label: 'Single message', icon: 'send' },
        ]}
      />

      {!connected ? (
        <NoteBox tone="warn" icon="alert">
          <div className="note-inline">
            <span><strong>The bot is offline.</strong> Start and connect it before sending messages.</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('connect')}>
              <Icon name="qr" size={13} /> Open connect
            </button>
          </div>
        </NoteBox>
      ) : null}

      {tab === 'broadcast' ? (
        <>
          <div className="bc-layout">
            <Card>
              <CardHead icon="users" title="Audience" subtitle="Choose who receives this broadcast" />
              <div className="radio-cards" role="radiogroup" aria-label="Audience">
                {TARGET_MODES.map((m) => {
                  const active = targetMode === m.key
                  return (
                    <label key={m.key} className={`radio-card ${active ? 'active' : ''}`}>
                      <input type="radio" name="bc-target" value={m.key} checked={active} onChange={() => setTargetMode(m.key)} />
                      <span className="radio-body">
                        <span className="radio-icon"><Icon name={m.icon} size={17} /></span>
                        <span className="radio-text">
                          <strong>{m.title}</strong>
                          <span>{m.sub}</span>
                        </span>
                        <span className="radio-tick"><Icon name="check" size={12} /></span>
                      </span>
                    </label>
                  )
                })}
              </div>

              {targetMode === 'selected' ? (
                <div className="bc-groups-area">
                  <div className="row-between bc-groups-head">
                    <strong className="small">Groups <span className="faint">{selected.size ? `· ${selected.size} selected` : ''}</span></strong>
                    <div className="row">
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelected(new Set(groups.map((g) => g.id)))} disabled={!groups.length}>Select all</button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelected(new Set())} disabled={!selected.size}>Clear</button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => { if (!connected) { toast('Connect the bot first', 'info'); return } loadGroups(true) }} disabled={groupsLoading}>
                        <Icon name="refresh" size={12} /> Reload
                      </button>
                    </div>
                  </div>
                  <div className="group-picker">
                    {!connected ? (
                      <EmptyState icon="info" title="Bot offline">Connect the bot to load its groups.</EmptyState>
                    ) : groupsLoading ? (
                      <>{[0, 1, 2].map((i) => <div className="skeleton" style={{ height: 38 }} key={i} />)}</>
                    ) : groupsError ? (
                      <NoteBox tone="bad" icon="alert">
                        {groupsError}{' '}
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => loadGroups(true)}>Retry</button>
                      </NoteBox>
                    ) : !groups.length ? (
                      <EmptyState icon="users" title="No groups found">No groups found for this account.</EmptyState>
                    ) : groups.map((g) => (
                      <label className={`check-row ${selected.has(g.id) ? 'checked' : ''}`} key={g.id}>
                        <input type="checkbox" checked={selected.has(g.id)} onChange={() => toggleGroup(g.id)} />
                        <span className="check-box"><Icon name="check" size={11} /></span>
                        <span className="g-name">{g.subject || '(no subject)'}</span>
                        <span className="g-size">{g.size != null ? `${fmtNum(g.size)} members` : ''}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ) : null}

              {targetMode === 'custom' ? (
                <div className="field bc-custom-area">
                  <label htmlFor="bc-custom">Recipients <span className="hint">one per line · up to 100 targets</span></label>
                  <textarea
                    className="textarea mono"
                    id="bc-custom"
                    rows={4}
                    placeholder={'6281234567890\n120363000000000000@g.us'}
                    spellCheck="false"
                    value={custom}
                    onChange={(e) => setCustom(e.target.value)}
                  />
                  <div className="desc">Digits become &lt;number&gt;@s.whatsapp.net. Full JIDs (…@g.us, …@newsletter, …@lid) pass through as-is.</div>
                </div>
              ) : null}
            </Card>

            <Card>
              <CardHead icon="send" title="Message" subtitle="Compose once, deliver to the whole audience" />
              <div className="field">
                <label htmlFor="bc-text">Message <span className={`char-count ${text.length > 8000 ? 'over' : ''}`}>{text.length} / 8000</span></label>
                <textarea
                  className="textarea bc-text"
                  id="bc-text"
                  rows={8}
                  maxLength={8000}
                  placeholder="Write the broadcast message…"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
              </div>
              <div className="field" style={{ marginTop: 16 }}>
                <label htmlFor="bc-delay">Delay between messages <span className="hint">reduces spam detection</span></label>
                <div className="range-row">
                  <input
                    type="range"
                    id="bc-delay"
                    min="300"
                    max="5000"
                    step="100"
                    value={delayMs}
                    aria-label="Delay between messages in milliseconds"
                    onChange={(e) => setDelayMs(Number(e.target.value))}
                  />
                  <span className="range-val mono">{(delayMs / 1000).toFixed(1)} s</span>
                </div>
              </div>
              <div className="bc-send-row">
                <button type="button" className="btn btn-primary btn-send" onClick={sendBroadcast} disabled={sending || !connected}>
                  {sending ? <Spinner size={15} /> : <Icon name="send" size={15} />}
                  {sending ? 'Sending…' : 'Send broadcast'}
                </button>
                <span className="small muted bc-estimate">{estimate}</span>
              </div>
            </Card>
          </div>

          <Card>
            <CardHead icon="activity" title="Result" subtitle="Delivery report for the last broadcast" />
            {renderResult()}
          </Card>
        </>
      ) : (
        <div className="grid grid-sidebar">
          <Card>
            <CardHead icon="send" title="Single message" subtitle="Send one message to a chat or group" />
            <div className="field">
              <label htmlFor="sg-jid">Recipient <span className="hint">phone number or JID</span></label>
              <input
                className="input mono"
                id="sg-jid"
                type="text"
                placeholder="6281234567890 or 120363…@g.us"
                spellCheck="false"
                autoComplete="off"
                value={singleJid}
                onChange={(e) => setSingleJid(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); sendSingle() } }}
              />
              <div className="desc">
                A bare phone number gets @s.whatsapp.net appended automatically.{singleJid.trim() ? <> Routes to <span className="mono">{singleTargetJid}</span>.</> : null}
              </div>
            </div>
            <div className="field" style={{ marginTop: 16 }}>
              <label htmlFor="sg-text">Message <span className={`char-count ${singleText.length > 8000 ? 'over' : ''}`}>{singleText.length} / 8000</span></label>
              <textarea
                className="textarea"
                id="sg-text"
                rows={6}
                maxLength={8000}
                placeholder="Write a message…"
                value={singleText}
                onChange={(e) => setSingleText(e.target.value)}
              />
            </div>
            <div className="bc-send-row">
              <button type="button" className="btn btn-primary" onClick={sendSingle} disabled={sendingSingle || !connected}>
                {sendingSingle ? <Spinner size={15} /> : <Icon name="send" size={15} />}
                {sendingSingle ? 'Sending…' : 'Send message'}
              </button>
            </div>
          </Card>

          <Card>
            <CardHead icon="clock" title="Recent sends" subtitle="Messages sent from this page" />
            {sends.length ? (
              <div className="entry-list send-list">
                {sends.map((s, i) => (
                  <div className="send-item" key={`${s.ts}-${i}`}>
                    <div className="send-item-top">
                      <span className="mono small send-jid">{s.jid}</span>
                      <span className="faint small nowrap">{fmtTime(s.ts)}</span>
                    </div>
                    <span className="small muted break">{s.preview}</span>
                    {s.id ? <span className="faint small mono">id {s.id}</span> : null}
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState icon="send" title="No messages yet">Messages sent from this page show up here.</EmptyState>
            )}
          </Card>
        </div>
      )}
    </div>
  )
}
