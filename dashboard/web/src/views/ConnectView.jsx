import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import { useApp, useConfirm, useToast } from '../lib/context.jsx'
import { botChip, copyText, fmtDuration, pad2, relTime } from '../lib/format.js'
import { Icon } from '../components/Icons.jsx'
import { Card, CardHead, Chip, KeyValue, NoteBox, SegTabs, Spinner } from '../components/ui.jsx'
import StarBorder from '../reactbits/StarBorder/StarBorder.jsx'

export function ConnectView() {
  const { bot, setBot, navigate, toast } = useApp()
  const confirm = useConfirm()
  const [tab, setTab] = useState('code')
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState(false)
  const [pairError, setPairError] = useState('')
  const [mockBusy, setMockBusy] = useState('')
  const [actionBusy, setActionBusy] = useState('')
  const [now, setNow] = useState(Date.now())
  const userPickedTab = useRef(false)
  const initializedTab = useRef(false)

  useEffect(() => {
    if (!bot) {
      api.get('/api/bot/status').then((res) => { if (res && res.bot) setBot(res.bot) }).catch(() => {})
    }
  }, [bot, setBot])

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [])

  const snap = bot || {}
  const pairing = snap.pairing || {}

  // Seed the phone field from the live snapshot, without overwriting typing.
  useEffect(() => {
    if (pairing.phone) setPhone((cur) => cur || String(pairing.phone))
  }, [pairing.phone])

  useEffect(() => {
    if (initializedTab.current) return
    if (snap.status === 'pairing' && pairing.method === 'qr') {
      initializedTab.current = true
      setTab('qr')
    } else if (snap.status === 'pairing' && pairing.method === 'code') {
      initializedTab.current = true
      setTab('code')
    }
  }, [snap.status, pairing.method])

  useEffect(() => {
    if (userPickedTab.current) return
    if (pairing.method === 'qr' && (pairing.qr || pairing.qrDataUrl)) setTab('qr')
    else if (pairing.method === 'code' && pairing.code) setTab('code')
  }, [pairing.method, pairing.qr, pairing.qrDataUrl, pairing.code])

  const pickTab = (next) => {
    userPickedTab.current = true
    setPairError('')
    setTab(next)
  }

  const requestCode = useCallback(async () => {
    if (busy) return
    const digits = String(phone || '').replace(/\D/g, '')
    if (!/^[0-9]{10,15}$/.test(digits)) {
      setPairError('Enter a valid WhatsApp number with country code (10–15 digits, no + or spaces).')
      const el = document.getElementById('pair-phone-input')
      if (el) el.focus()
      return
    }
    setPairError('')
    setBusy(true)
    try {
      const res = await api.post('/api/bot/pair', { method: 'code', phone: digits })
      if (res && res.bot) setBot(res.bot)
    } catch (err) {
      setPairError((err && err.message) || 'Could not request a pairing code')
    } finally {
      setBusy(false)
    }
  }, [busy, phone, setBot])

  const requestQr = useCallback(async () => {
    if (busy) return
    setPairError('')
    setBusy(true)
    try {
      const res = await api.post('/api/bot/pair', { method: 'qr' })
      if (res && res.bot) setBot(res.bot)
    } catch (err) {
      setPairError((err && err.message) || 'Could not generate a QR code')
    } finally {
      setBusy(false)
    }
  }, [busy, setBot])

  const copyCode = async () => {
    const text = pairing.codeRaw || (pairing.code ? String(pairing.code).replace(/-/g, '') : '')
    if (!text) return
    const ok = await copyText(text)
    toast(ok ? `Copied ${pairing.code || text}` : 'Could not copy — select the code manually', ok ? 'ok' : 'err')
  }

  const mockComplete = async () => {
    if (mockBusy) return
    setMockBusy('complete')
    try {
      const res = await api.post('/api/bot/mock/complete', {})
      if (res && res.bot) setBot(res.bot)
      toast('Mock device linked — the dashboard now behaves as connected', 'ok')
    } catch (err) {
      toast((err && err.message) || 'Could not complete mock pairing', 'err')
    } finally {
      setMockBusy('')
    }
  }

  const mockUnlink = async () => {
    if (mockBusy) return
    setMockBusy('unlink')
    try {
      const res = await api.post('/api/bot/mock/unlink', {})
      if (res && res.bot) setBot(res.bot)
      toast('Mock session unlinked', 'info')
    } catch (err) {
      toast((err && err.message) || 'Could not unlink the mock session', 'err')
    } finally {
      setMockBusy('')
    }
  }

  const botAction = async (kind) => {
    if (actionBusy) return
    if (kind === 'stop') {
      const ok = await confirm({
        title: 'Stop the bot?',
        body: 'The bot will disconnect from WhatsApp and stop handling messages until you start it again.',
        confirmLabel: 'Stop bot',
        danger: true,
      })
      if (!ok) return
    }
    setActionBusy(kind)
    try {
      const res = kind === 'restart' ? await api.post('/api/bot/restart', {}) : await api.post('/api/bot/stop', {})
      if (res && res.bot) setBot(res.bot)
      toast(kind === 'restart' ? 'Bot restarted' : 'Bot stopped', 'ok')
    } catch (err) {
      toast((err && err.message) || 'Action failed', 'err')
    } finally {
      setActionBusy('')
    }
  }

  const connected = snap.status === 'connected'
  const chip = botChip(snap)
  const errText = pairError || (snap.status === 'error' ? (snap.lastError || pairing.error || '') : '')
  const left = pairing.expiresAt ? Number(pairing.expiresAt) - now : 0
  const codeExpired = pairing.expiresAt ? left <= 0 : false
  const leftSec = Math.max(0, Math.ceil(left / 1000))
  const codeTimer = left > 0 ? `${Math.floor(leftSec / 60)}:${pad2(leftSec % 60)}` : '0:00'

  const liveRows = useMemo(() => ([
    ['Mode', snap.mock ? 'Mock simulation' : 'Real bot process'],
    ['Status', chip.label],
    ['Stage', snap.stage || '—'],
    ['PID', snap.pid ? String(snap.pid) : '—'],
    ['Control API', snap.controlPort ? `127.0.0.1:${snap.controlPort}` : 'not ready'],
    ['Started', snap.startedAt ? relTime(snap.startedAt) : '—'],
    ['Pairing', pairing.method ? `${pairing.method}${pairing.code ? ` · ${pairing.code}` : ''}` : '—'],
    ['Number', pairing.phone ? `+${pairing.phone}` : (snap.user && snap.user.phone ? `+${snap.user.phone}` : '—')],
    ['Account', snap.user ? (snap.user.name || snap.user.phone || 'linked') : '—'],
    ['Uptime', snap.startedAt ? fmtDuration(Math.max(0, now - snap.startedAt)) : '—'],
  ]), [snap, pairing, chip.label, now])

  // Step timeline mirrors the old dashboard's guided flow.
  let steps
  let stepsSub
  if (connected) {
    stepsSub = 'Device linked'
    steps = [
      ['Request', 'Pairing request sent to WhatsApp', 'done'],
      ['Scan or enter', 'Device verified from your phone', 'done'],
      ['Approve', 'WhatsApp accepted the link', 'done'],
      ['Connected', 'The bot is online and receiving chats', 'done'],
    ]
  } else if (tab === 'code') {
    const hasCode = Boolean(pairing.code)
    stepsSub = 'Phone number pairing'
    steps = [
      ['Request a code', 'Enter your number and request a pairing code', hasCode ? 'done' : 'active'],
      ['Enter it on your phone', 'WhatsApp or WhatsApp Business → Linked devices → Link with phone number', hasCode ? 'active' : 'pending'],
      ['Approve the link', 'Keep WhatsApp open while the device links', 'pending'],
      ['Connected', 'The bot goes online automatically', 'pending'],
    ]
  } else {
    const hasQr = Boolean(pairing.qrDataUrl || pairing.qr)
    stepsSub = 'QR code pairing'
    steps = [
      ['Generate a QR code', 'Ask WhatsApp for a fresh pairing code', hasQr ? 'done' : 'active'],
      ['Scan from your phone', 'WhatsApp or WhatsApp Business → Linked devices → Link a device', hasQr ? 'active' : 'pending'],
      ['Approve the link', 'Keep the phone online while the devices pair', 'pending'],
      ['Connected', 'The bot goes online automatically', 'pending'],
    ]
  }

  const renderCodeStage = () => {
    if (pairing.method === 'code' && pairing.code) {
      return (
        <div className="pair-stage-inner">
          <StarBorder as="div" className="pair-code-frame" color="#c8ff3d" trailColor="#3ee6c4" duration={4} thickness={1} radius={22} backgroundColor="#070c0a" glow={0.3}>
            <div className="pair-code-label">PAIRING CODE</div>
            <div className="pair-code-text" id="pair-code-text">{pairing.code}</div>
            <button type="button" className="pair-copy-icon" onClick={copyCode} title="Copy code" aria-label="Copy pairing code">
              <Icon name="copy" size={16} />
            </button>
          </StarBorder>
          <div className="pair-meta-row">
            <Chip tone={codeExpired ? 'bad' : 'info'}>{codeExpired ? 'Code expired' : `Expires in ${codeTimer}`}</Chip>
            <span className="small muted">Requested for <span className="mono">+{pairing.phone || phone || '—'}</span></span>
          </div>
          <div className="row pair-actions">
            <button type="button" className="btn btn-primary" onClick={copyCode}><Icon name="copy" size={14} /> Copy code</button>
            <button type="button" className="btn btn-ghost" onClick={requestCode} disabled={busy}>
              {busy ? <Spinner size={14} /> : <Icon name="refresh" size={14} />} Request new code
            </button>
          </div>
          <p className="pair-hint">On your phone open <strong>WhatsApp or WhatsApp Business → Linked devices → Link with phone number</strong>, then enter this code.</p>
        </div>
      )
    }
    if (busy && tab === 'code') {
      return (
        <div className="pair-loading">
          <span className="pair-spinner"><Spinner size={30} /></span>
          <strong>Requesting pairing code…</strong>
          <span>The bot is connecting to WhatsApp. This usually takes 5–20 seconds.</span>
        </div>
      )
    }
    if (snap.running && pairing.method === 'qr') {
      return (
        <div className="pair-stage-inner">
          <NoteBox tone="warn">A QR pairing session is active. Requesting a code replaces it — or open the QR tab to scan the current code.</NoteBox>
          <div className="row pair-actions"><button type="button" className="btn btn-primary" onClick={requestCode} disabled={busy}><Icon name="key" size={14} /> Request code anyway</button></div>
        </div>
      )
    }
    if (snap.running) {
      return (
        <div className="pair-loading">
          <span className="pair-spinner"><Spinner size={30} /></span>
          <strong>Waiting for WhatsApp…</strong>
          <span>The bot process is booting and will show a pairing code here.</span>
        </div>
      )
    }
    return (
      <div className="pair-empty">
        <span className="pair-empty-icon"><Icon name="key" size={26} /></span>
        <strong>No pairing code yet</strong>
        <span>Enter your WhatsApp number above, then request a code.</span>
      </div>
    )
  }

  const renderQrStage = () => {
    if (pairing.method === 'qr' && pairing.qrDataUrl) {
      return (
        <div className="pair-stage-inner">
          <div className="qr-frame">
            <img src={pairing.qrDataUrl} alt="WhatsApp pairing QR code" width="236" height="236" />
            <span className="qr-corner tl" /><span className="qr-corner tr" /><span className="qr-corner bl" /><span className="qr-corner br" />
          </div>
          <div className="row pair-actions">
            <button type="button" className="btn btn-ghost" onClick={requestQr} disabled={busy}>
              {busy ? <Spinner size={14} /> : <Icon name="refresh" size={14} />} Generate new QR
            </button>
          </div>
          <p className="pair-hint">Open <strong>WhatsApp or WhatsApp Business → Linked devices → Link a device</strong> and scan this QR code. If the code expires, a fresh one is issued automatically.</p>
        </div>
      )
    }
    if (pairing.method === 'qr' && pairing.qr) {
      return (
        <div className="pair-loading">
          <span className="pair-spinner"><Spinner size={30} /></span>
          <strong>Rendering QR code…</strong>
          <details className="qr-raw">
            <summary>Having trouble? Show the raw payload</summary>
            <textarea className="textarea mono" readOnly rows={3} value={pairing.qr} />
          </details>
        </div>
      )
    }
    if (busy && tab === 'qr') {
      return (
        <div className="pair-loading">
          <span className="pair-spinner"><Spinner size={30} /></span>
          <strong>Generating QR code…</strong>
          <span>The bot is connecting to WhatsApp. The code appears here the moment it is ready.</span>
        </div>
      )
    }
    if (snap.running && pairing.method === 'qr') {
      return (
        <div className="pair-loading">
          <span className="pair-spinner"><Spinner size={30} /></span>
          <strong>Generating QR code…</strong>
          <span>The bot is connecting to WhatsApp. The code appears here the moment it is ready.</span>
        </div>
      )
    }
    const codeActive = snap.running && pairing.method === 'code'
    return (
      <div className="pair-stage-inner">
        <div className="qr-placeholder"><Icon name="qr" size={42} /><span>No active QR code</span></div>
        {codeActive ? <NoteBox tone="warn">A pairing code request is active. Generating a QR code replaces it.</NoteBox> : null}
        <div className="row pair-actions">
          <button type="button" className="btn btn-primary" onClick={requestQr} disabled={busy}>
            {busy ? <Spinner size={14} /> : <Icon name="qr" size={14} />} Generate QR code
          </button>
        </div>
        {!codeActive ? <p className="pair-hint">Open <strong>WhatsApp or WhatsApp Business → Linked devices → Link a device</strong> on your phone, then scan the code.</p> : null}
      </div>
    )
  }

  return (
    <div className="pair-layout">
      <div className="stack">
        <Card className="pair-card">
          <div className="pair-head">
            <SegTabs
              ariaLabel="Pairing method"
              value={tab}
              onChange={pickTab}
              tabs={[
                { key: 'code', label: 'Pairing code', icon: 'phone' },
                { key: 'qr', label: 'QR code', icon: 'qr' },
              ]}
            />
            <Chip tone={chip.cls}>{chip.label}</Chip>
          </div>

          {errText ? <NoteBox tone="bad" icon="alert" className="pair-error">{errText}</NoteBox> : null}
          <NoteBox tone="info">
            Works with <strong>WhatsApp Messenger</strong> and <strong>WhatsApp Business</strong>. Business numbers pair the same way: open WhatsApp Business → Linked devices, then enter the code or scan the QR.
          </NoteBox>

          {!connected && tab === 'code' ? (
            <div className="field pair-phone-field">
              <label htmlFor="pair-phone-input">WhatsApp number <span className="hint">country code · digits only</span></label>
              <div className="pair-phone-row">
                <div className="phone-prefix" aria-hidden="true">+</div>
                <input
                  className="input mono"
                  id="pair-phone-input"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="6281234567890"
                  maxLength={16}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 16))}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); requestCode() } }}
                />
                <button type="button" className="btn btn-primary pair-code-btn" onClick={requestCode} disabled={busy}>
                  {busy && tab === 'code' ? <Spinner size={14} /> : <Icon name="key" size={14} />}
                  {pairing.code ? 'Request new code' : 'Request code'}
                </button>
              </div>
              <div className="desc">Include the country code, without + or spaces (10–15 digits). Example: 6281234567890.</div>
            </div>
          ) : null}

          <div className="pair-stage">
            {connected ? (
              <div className="pair-success">
                <span className="pair-success-glyph"><Icon name="check" size={28} /></span>
                <h3>Device linked</h3>
                <p>{snap.user && snap.user.name ? snap.user.name : 'Your WhatsApp device'} is online and handling messages.</p>
                <KeyValue
                  className="pair-success-kv"
                  rows={[
                    ['Account', snap.user && snap.user.name ? snap.user.name : '—'],
                    ['Phone', snap.user && snap.user.phone ? `+${snap.user.phone}` : '—'],
                    ['JID', <span className="mono break">{snap.user && snap.user.id ? snap.user.id : '—'}</span>],
                    ['Public mode', snap.publicMode ? 'Enabled' : 'Disabled'],
                  ]}
                />
                <div className="row pair-actions">
                  <button type="button" className="btn btn-primary" onClick={() => navigate('broadcast')}><Icon name="megaphone" size={14} /> Open broadcast</button>
                  <button type="button" className="btn btn-ghost" onClick={() => botAction('restart')} disabled={Boolean(actionBusy)}>
                    {actionBusy === 'restart' ? <Spinner size={14} /> : <Icon name="refresh" size={14} />} Restart bot
                  </button>
                  <button type="button" className="btn btn-ghost" onClick={() => botAction('stop')} disabled={Boolean(actionBusy)}>
                    {actionBusy === 'stop' ? <Spinner size={14} /> : <Icon name="power" size={14} />} Stop bot
                  </button>
                </div>
              </div>
            ) : tab === 'code' ? renderCodeStage() : renderQrStage()}
          </div>
          {!connected && snap.running ? (
            <div className="row pair-actions pair-running-actions">
              <button type="button" className="btn btn-ghost" onClick={() => botAction('stop')} disabled={Boolean(actionBusy)}>
                {actionBusy === 'stop' ? <Spinner size={14} /> : <Icon name="power" size={14} />} Stop bot
              </button>
              <span className="small muted">Cancel this pairing session and stop the bot process.</span>
            </div>
          ) : null}
        </Card>

        {snap.mock ? (
          <Card className="mock-card" spotlightColor="#a78bfa">
            <CardHead icon="sparkles" title="Mock tools" subtitle="Simulate device events without touching WhatsApp">
              <Chip tone="mock">MOCK MODE</Chip>
            </CardHead>
            <div className="row">
              <button
                type="button"
                className="btn btn-violet"
                onClick={mockComplete}
                disabled={Boolean(mockBusy) || !['pairing', 'starting', 'error'].includes(snap.status)}
              >
                {mockBusy === 'complete' ? <Spinner size={14} /> : <Icon name="check" size={14} />} Complete pairing
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={mockUnlink}
                disabled={Boolean(mockBusy) || !['connected', 'pairing', 'starting', 'disconnected'].includes(snap.status)}
              >
                {mockBusy === 'unlink' ? <Spinner size={14} /> : <Icon name="link" size={14} />} Unlink mock session
              </button>
            </div>
            <p className="small muted mock-note">
              Mock mode runs when the dashboard starts with <code className="mono">IBUKUN_MOCK_BOT=1</code>. Start a pairing to issue a demo code or QR, then complete it here.
            </p>
          </Card>
        ) : null}
      </div>

      <div className="stack">
        <Card>
          <CardHead icon="activity" title="Live state" subtitle="Updates in real time over the socket" />
          <KeyValue rows={liveRows.map(([k, v]) => [k, <span className={k === 'Stage' || k === 'Pairing' ? 'mono' : ''}>{v}</span>])} />
        </Card>

        <Card>
          <CardHead icon="list" title="Linking steps" subtitle={stepsSub} />
          <div className="steps">
            {steps.map(([title, text, state], i) => (
              <div className={`step ${state}`} key={title}>
                <div className="step-dot">{state === 'done' ? <Icon name="check" size={12} /> : i + 1}</div>
                <div className="step-text">
                  <strong>{title}</strong>
                  <span>{text}</span>
                </div>
              </div>
            ))}
          </div>
          <NoteBox className="steps-note">Keep your phone online while linking. If pairing fails, check that the number uses WhatsApp and request a fresh code or QR.</NoteBox>
        </Card>
      </div>
    </div>
  )
}
