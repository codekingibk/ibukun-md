import React, { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../lib/api.js'
import { useApp, useConfirm, useToast } from '../lib/context.jsx'
import { onLogEvent } from '../lib/logBus.js'
import { botChip, fmtBytes, fmtDuration, fmtNum, humanStatus, relTime } from '../lib/format.js'
import { Icon } from '../components/Icons.jsx'
import { Card, CardHead, EmptyState, LogLine, NoteBox, Spinner } from '../components/ui.jsx'
import CountUp from '../reactbits/CountUp/CountUp.jsx'
import GradientText from '../reactbits/GradientText/GradientText.jsx'
import SpecularButton from '../reactbits/SpecularButton/SpecularButton.jsx'
import FadeContent from '../reactbits/FadeContent/FadeContent.jsx'

const QUICK_ACTIONS = [
  { goto: 'connect', icon: 'qr', title: 'Connect device', sub: 'Pair with code or QR' },
  { goto: 'broadcast', icon: 'megaphone', title: 'Broadcast', sub: 'Message groups or lists' },
  { goto: 'commands', icon: 'terminal', title: 'Commands', sub: 'Search the catalog' },
  { goto: 'config', icon: 'sliders', title: 'Configuration', sub: 'Behaviour & branding' },
  { goto: 'access', icon: 'users', title: 'Access lists', sub: 'Owners, tiers, rentals' },
  { goto: 'backups', icon: 'archive', title: 'Backups', sub: 'Snapshot & restore data' },
]

function heroContent(snap, botName) {
  const user = snap.user || {}
  const pairing = snap.pairing || {}
  const status = snap.status
  let kicker = 'STANDBY'
  let headline = { text: `${botName} is offline` }
  let desc = 'Start the bot to link a device or resume handling chats.'
  let tone = 'offline'
  let icon = 'power'
  if (status === 'connected') {
    kicker = 'ONLINE'
    tone = 'online'
    icon = 'wifi'
    const who = user.name || user.phone || 'Linked device'
    headline = { gradient: botName, tail: ' is connected' }
    desc = `Signed in as ${who}${user.phone ? ` · +${user.phone}` : ''}. Broadcast updates, tune behaviour or watch the logs roll in.`
  } else if (status === 'pairing') {
    kicker = 'ACTION NEEDED'
    tone = 'pairing'
    icon = pairing.method === 'qr' ? 'qr' : 'key'
    if (pairing.method === 'code' && pairing.code) {
      headline = { gradient: pairing.code, tail: ' is ready' }
      desc = `Enter this pairing code on WhatsApp for +${pairing.phone || 'your number'}. Open Connect to copy it or request a new one.`
    } else if (pairing.method === 'qr' && (pairing.qrDataUrl || pairing.qr)) {
      headline = { text: 'Scan the pairing QR' }
      desc = 'Open Connect, then scan from WhatsApp or WhatsApp Business → Linked devices → Link a device.'
    } else {
      headline = { text: 'Waiting for WhatsApp' }
      desc = 'The bot is starting up and will show a pairing code or QR code in a moment.'
    }
  } else if (status === 'starting' || status === 'stopping') {
    kicker = 'WORKING'
    tone = 'working'
    icon = 'refresh'
    headline = { text: status === 'starting' ? `${botName} is starting` : `${botName} is stopping` }
    desc = status === 'starting' ? 'Launching the bot process and preparing the WhatsApp socket…' : 'Shutting the bot process down safely…'
  } else if (status === 'disconnected') {
    kicker = 'ATTENTION'
    tone = 'error'
    icon = 'alert'
    headline = { text: 'Connection lost' }
    desc = snap.lastError || 'The WhatsApp socket closed. Restart the bot or check the logs.'
  } else if (status === 'error') {
    kicker = 'ATTENTION'
    tone = 'error'
    icon = 'alert'
    headline = { text: 'The bot needs attention' }
    desc = snap.lastError || (pairing.error ? String(pairing.error) : 'The last run ended with an error. Check the logs for details.')
  }
  return { kicker, headline, desc, tone, icon }
}

export function OverviewView() {
  const { bot, setBot, navigate, toast } = useApp()
  const confirm = useConfirm()
  const [data, setData] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState('')
  const [logs, setLogs] = useState([])
  const [now, setNow] = useState(Date.now())
  const logsRef = useRef(null)
  const loadedAtRef = useRef(Date.now())

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const res = await api.get('/api/overview')
      loadedAtRef.current = Date.now()
      setData(res)
      if (res.bot) setBot(res.bot)
    } catch (err) {
      if (err && err.status === 401) return
      setLoadError((err && err.message) || 'Could not load the overview')
    }
  }, [setBot])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    let alive = true
    api.get('/api/logs?limit=8').then((res) => {
      if (alive) setLogs((res && res.logs) || [])
    }).catch(() => {})
    const off = onLogEvent((type, payload) => {
      if (type === 'log' && payload) {
        setLogs((list) => (list.some((l) => l.id === payload.id) ? list : [...list.slice(-13), payload]))
      }
    })
    return () => { alive = false; off() }
  }, [])

  useEffect(() => {
    const el = logsRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [logs])

  const snap = bot || (data && data.bot) || null
  const cfg = (data && data.config) || {}
  const counts = (data && data.counts) || { commands: 0, categories: 0, backups: 0, envConfigured: 0, envTotal: 0 }
  const system = (data && data.system) || {}
  const audits = (data && data.audit) || []
  const hero = heroContent(snap || {}, cfg.botName || 'IBUKUN MD')
  const chip = botChip(snap)
  const uptime = snap && snap.startedAt ? fmtDuration(now - snap.startedAt) : '—'
  const dashUptime = system.dashboardUptimeMs ? system.dashboardUptimeMs + (now - loadedAtRef.current) : 0
  const metrics = (snap && snap.metrics) || {}
  const recentCommands = ((snap && snap.recentCommands) || []).slice().reverse()
  const envPct = counts.envTotal ? Math.round((counts.envConfigured / counts.envTotal) * 100) : 0

  const runAction = async (action) => {
    if (busy) return
    if (action === 'stop-bot') {
      const ok = await confirm({
        title: 'Stop the bot?',
        body: 'The bot will disconnect from WhatsApp and stop handling messages until you start it again.',
        confirmLabel: 'Stop bot',
        danger: true,
      })
      if (!ok) return
    }
    const labels = { 'start-bot': 'Starting…', 'stop-bot': 'Stopping…', 'restart-bot': 'Restarting…' }
    const done = { 'start-bot': 'Bot start requested', 'stop-bot': 'Bot stopped', 'restart-bot': 'Bot restarted' }
    setBusy(action)
    try {
      let res
      if (action === 'start-bot') res = await api.post('/api/bot/start', { mode: 'normal' })
      else if (action === 'stop-bot') res = await api.post('/api/bot/stop', {})
      else res = await api.post('/api/bot/restart', {})
      if (res && res.bot) setBot(res.bot)
      toast(done[action], 'ok')
    } catch (err) {
      toast((err && err.message) || 'Action failed', 'err')
    } finally {
      setBusy('')
    }
  }

  if (!data && !loadError) {
    return (
      <div className="stack">
        <div className="hero-card skeleton hero-skeleton" />
        <div className="grid grid-4">
          {Array.from({ length: 4 }).map((_, i) => <div className="skeleton stat-skeleton" key={i} />)}
        </div>
        <div className="grid grid-sidebar">
          <div className="skeleton" style={{ height: 260 }} />
          <div className="skeleton" style={{ height: 260 }} />
        </div>
      </div>
    )
  }

  if (loadError && !data) {
    return (
      <Card>
        <NoteBox tone="bad" icon="alert">
          <strong>Could not load the overview.</strong> {loadError}
          <div style={{ marginTop: 12 }}>
            <button type="button" className="btn btn-primary btn-sm" onClick={load}>Try again</button>
          </div>
        </NoteBox>
      </Card>
    )
  }

  const statusClass = snap ? snap.status : 'stopped'
  const ghostBusy = (key) => busy === key

  return (
    <div className="stack overview-stack">
      <Card className={`hero-card tone-${hero.tone}`} spotlightColor={hero.tone === 'error' ? '#fb7185' : hero.tone === 'pairing' ? '#fbbf24' : '#c8ff3d'}>
        <div className="hero-grid">
          <div className="hero-copy">
            <div className={`hero-kicker ${hero.tone}`}>
              <span className="pulse-dot" />
              <span>{hero.kicker}</span>
              <span className="hero-kicker-sep" />
              <span className="hero-kicker-mode">{snap && snap.mock ? 'MOCK SIMULATION' : 'LIVE BOT PROCESS'}</span>
            </div>
            <h2 className="hero-title">
              {hero.headline.gradient ? (
                <>
                  <GradientText colors={['#c8ff3d', '#7df5d3', '#e9ffb0', '#c8ff3d']} animationSpeed={6} yoyo scale={2}>
                    {hero.headline.gradient}
                  </GradientText>
                  <span>{hero.headline.tail}</span>
                </>
              ) : (
                <span>{hero.headline.text}</span>
              )}
            </h2>
            <p className="hero-desc">{hero.desc}</p>
            <div className="hero-actions">
              {(!snap || snap.status === 'stopped' || snap.status === 'error') ? (
                <>
                  <SpecularButton
                    size="md"
                    radius={14}
                    className="hero-primary"
                    tint="#c8ff3d"
                    tintOpacity={1}
                    textColor="#07100a"
                    baseColor="#c8ff3d"
                    lineColor="#f2ffd0"
                    idleIntensity={0.5}
                    intensity={1.3}
                    glow={0.45}
                    disabled={Boolean(busy)}
                    onClick={() => runAction('start-bot')}
                  >
                    {ghostBusy('start-bot') ? <Spinner size={15} /> : <Icon name="play" size={15} />}
                    {ghostBusy('start-bot') ? 'Starting…' : 'Start bot'}
                  </SpecularButton>
                  <button type="button" className="btn btn-ghost btn-md" onClick={() => navigate('connect')}>
                    <Icon name="qr" size={15} /> Pair a device
                  </button>
                </>
              ) : null}
              {snap && snap.status === 'connected' ? (
                <>
                  <SpecularButton
                    size="md"
                    radius={14}
                    className="hero-primary"
                    tint="#c8ff3d"
                    tintOpacity={1}
                    textColor="#07100a"
                    baseColor="#c8ff3d"
                    lineColor="#f2ffd0"
                    idleIntensity={0.5}
                    intensity={1.3}
                    glow={0.45}
                    onClick={() => navigate('broadcast')}
                  >
                    <Icon name="megaphone" size={15} /> Open broadcast
                  </SpecularButton>
                  <button type="button" className="btn btn-ghost btn-md" onClick={() => runAction('restart-bot')} disabled={Boolean(busy)}>
                    {ghostBusy('restart-bot') ? <Spinner size={14} /> : <Icon name="refresh" size={15} />} Restart bot
                  </button>
                  <button type="button" className="btn btn-ghost btn-md" onClick={() => runAction('stop-bot')} disabled={Boolean(busy)}>
                    {ghostBusy('stop-bot') ? <Spinner size={14} /> : <Icon name="power" size={15} />} Stop bot
                  </button>
                </>
              ) : null}
              {snap && snap.status === 'pairing' ? (
                <>
                  <button type="button" className="btn btn-primary btn-md" onClick={() => navigate('connect')}>
                    <Icon name="qr" size={15} /> Open pairing
                  </button>
                  <button type="button" className="btn btn-ghost btn-md" onClick={() => runAction('stop-bot')} disabled={Boolean(busy)}>
                    {ghostBusy('stop-bot') ? <Spinner size={14} /> : <Icon name="power" size={15} />} Cancel
                  </button>
                </>
              ) : null}
              {snap && (snap.status === 'starting' || snap.status === 'stopping') ? (
                <button type="button" className="btn btn-primary btn-md" onClick={() => navigate('connect')}>
                  <Icon name="qr" size={15} /> View connect
                </button>
              ) : null}
              {snap && snap.status === 'disconnected' ? (
                <>
                  <button type="button" className="btn btn-primary btn-md" onClick={() => runAction('restart-bot')} disabled={Boolean(busy)}>
                    {ghostBusy('restart-bot') ? <Spinner size={14} /> : <Icon name="refresh" size={15} />} Restart bot
                  </button>
                  <button type="button" className="btn btn-ghost btn-md" onClick={() => navigate('logs')}>
                    <Icon name="activity" size={15} /> View logs
                  </button>
                </>
              ) : null}
            </div>
          </div>

          <div className={`hero-visual ${hero.tone}`} aria-hidden="true">
            <div className="hero-orb">
              <span className="orb-ring ring-1" />
              <span className="orb-ring ring-2" />
              <span className="orb-ring ring-3" />
              <span className="orb-core">
                <Icon name={hero.icon} size={30} />
              </span>
            </div>
            <div className="hero-visual-label">
              <span className={`status-orb ${statusClass}`} />
              {snap ? humanStatus(snap.status) : 'Offline'}
              {snap && snap.connected && snap.publicMode ? ' · Public' : snap ? ' · Self' : ''}
            </div>
          </div>
        </div>

        <div className="hero-meta">
          <div className="hero-meta-item">
            <span>Status</span>
            <strong><span className={`status-orb ${statusClass}`} />{snap ? humanStatus(snap.status) : 'Stopped'}</strong>
          </div>
          <div className="hero-meta-item">
            <span>Uptime</span>
            <strong className="mono">{uptime}</strong>
          </div>
          <div className="hero-meta-item">
            <span>Device</span>
            <strong>{snap && snap.user && snap.user.phone ? `+${snap.user.phone}` : '—'}</strong>
          </div>
          <div className="hero-meta-item">
            <span>Prefix</span>
            <strong className="mono">{cfg.prefix || '.'}</strong>
          </div>
          <div className="hero-meta-item">
            <span>Timezone</span>
            <strong>{cfg.timezone || '—'}</strong>
          </div>
        </div>
      </Card>

      {snap && snap.lastError && snap.status === 'error' ? (
        <NoteBox tone="bad" icon="alert"><strong>Last error:</strong> {snap.lastError}</NoteBox>
      ) : null}

      <div className="grid grid-4 stat-grid">
        <Card className="stat-card" spotlightColor="#a78bfa">
          <div className="stat-top">
            <span className="stat-label">Commands</span>
            <span className="stat-icon violet"><Icon name="terminal" size={16} /></span>
          </div>
          <div className="stat-value"><CountUp to={counts.commands || 0} duration={1.6} separator="," /></div>
          <div className="stat-foot">{counts.categories || 0} categories in the catalog</div>
        </Card>
        <Card className="stat-card" spotlightColor="#3ee6c4">
          <div className="stat-top">
            <span className="stat-label">Messages sent</span>
            <span className="stat-icon cyan"><Icon name="send" size={16} /></span>
          </div>
          <div className="stat-value"><CountUp to={Number(metrics.messagesSent || 0)} duration={1.4} separator="," /></div>
          <div className="stat-foot"><span className="mono">{fmtNum(metrics.broadcastsSent || 0)}</span> broadcast deliveries</div>
        </Card>
        <Card className="stat-card" spotlightColor="#fbbf24">
          <div className="stat-top">
            <span className="stat-label">Backups</span>
            <span className="stat-icon amber"><Icon name="archive" size={16} /></span>
          </div>
          <div className="stat-value"><CountUp to={counts.backups || 0} duration={1.4} /></div>
          <div className="stat-foot">Restore points in database/backups</div>
        </Card>
        <Card className="stat-card" spotlightColor="#fb7185">
          <div className="stat-top">
            <span className="stat-label">Integrations</span>
            <span className="stat-icon rose"><Icon name="key" size={16} /></span>
          </div>
          <div className="stat-value stat-value-frac">
            <CountUp to={counts.envConfigured || 0} duration={1.4} />
            <span className="stat-slash">/</span>
            <span className="stat-denom">{counts.envTotal || 0}</span>
          </div>
          <div className="progress"><i style={{ width: `${envPct}%` }} /></div>
          <div className="stat-foot">{envPct}% of environment keys configured</div>
        </Card>
      </div>

      <div className="grid grid-sidebar overview-columns">
        <div className="stack">
          <FadeContent blur={false} duration={0.6} trigger="mount" delay={0.05}>
            <Card>
              <CardHead icon="zap" title="Quick actions" subtitle="Jump straight into the task you need" />
              <div className="quick-grid">
                {QUICK_ACTIONS.map((q) => (
                  <button type="button" className="quick-btn" key={q.goto} onClick={() => navigate(q.goto)}>
                    <span className="quick-icon"><Icon name={q.icon} size={18} /></span>
                    <span className="quick-text">
                      <strong>{q.title}</strong>
                      <small>{q.goto === 'commands' ? `Search ${fmtNum(counts.commands)} commands` : q.sub}</small>
                    </span>
                    <Icon name="arrow-up-right" size={15} className="quick-arrow" />
                  </button>
                ))}
              </div>
            </Card>
          </FadeContent>

          <Card>
            <CardHead icon="terminal" title="Recent commands" subtitle="Commands detected in incoming chats">
              <button type="button" className="link-btn" onClick={() => navigate('logs')}>Open logs <Icon name="arrow-right" size={13} /></button>
            </CardHead>
            {recentCommands.length ? (
              <div className="entry-list">
                {recentCommands.map((c, i) => (
                  <div className="entry-item" key={`${c.command}-${c.ts}-${i}`}>
                    <span className="entry-cmd"><span className="prompt-dot" />{c.command}</span>
                    {c.chatType ? <span className="badge">{c.chatType}</span> : null}
                    <span className="entry-time">{relTime(c.ts)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState icon="terminal" title="No commands detected yet">They will show up here as chats arrive.</EmptyState>
            )}
          </Card>

          <Card>
            <CardHead icon="shield" title="Recent activity" subtitle="Latest dashboard actions">
              <button type="button" className="link-btn" onClick={() => navigate('audit')}>View audit trail <Icon name="arrow-right" size={13} /></button>
            </CardHead>
            {audits.length ? (
              <div className="audit-list">
                {audits.map((a, i) => (
                  <div className="audit-row" key={`${a.ts}-${i}`}>
                    <span className="audit-action">{a.action}</span>
                    <div className="audit-main">
                      <div className="audit-detail">{a.detail || '—'}</div>
                      <div className="audit-meta">{a.actor}{a.ip ? ` · ${a.ip}` : ''} · {relTime(a.ts)}</div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState icon="shield" title="No activity yet">Dashboard actions will be recorded here.</EmptyState>
            )}
          </Card>
        </div>

        <div className="stack">
          <Card>
            <CardHead icon="server" title="System" subtitle="Control room process" />
            <dl className="kv">
              <div className="kv-row"><dt>Mode</dt><dd>{snap && snap.mock ? 'Mock simulation' : 'Live bot process'}</dd></div>
              <div className="kv-row"><dt>Status</dt><dd>{snap ? humanStatus(snap.status) : '—'}</dd></div>
              <div className="kv-row"><dt>Bot PID</dt><dd className="mono">{snap && snap.pid ? snap.pid : '—'}</dd></div>
              <div className="kv-row"><dt>Control API</dt><dd className="mono">{snap && snap.controlPort ? `127.0.0.1:${snap.controlPort}` : '—'}</dd></div>
              <div className="kv-row"><dt>Node</dt><dd className="mono">{system.node || '—'}</dd></div>
              <div className="kv-row"><dt>Host</dt><dd>{system.platform || '—'} · {system.arch || '—'}</dd></div>
              <div className="kv-row"><dt>Memory (RSS)</dt><dd>{fmtBytes(system.memoryRss || 0)}</dd></div>
              <div className="kv-row"><dt>Dashboard up</dt><dd>{fmtDuration(dashUptime)}</dd></div>
              <div className="kv-row"><dt>Version</dt><dd className="mono">v{system.dashboardVersion || '2.0.0'}</dd></div>
            </dl>
          </Card>

          <Card>
            <CardHead icon="activity" title="Latest output" subtitle="Last lines from the live log buffer">
              <button type="button" className="link-btn" onClick={() => navigate('logs')}>All logs <Icon name="arrow-right" size={13} /></button>
            </CardHead>
            <div className="log-window compact" ref={logsRef}>
              {logs.length ? logs.map((entry) => <LogLine key={entry.id} entry={entry} />) : (
                <div className="log-empty"><Icon name="activity" size={18} /> No output captured yet.</div>
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}
