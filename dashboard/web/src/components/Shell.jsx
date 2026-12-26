import React, { useEffect, useRef, useState } from 'react'
import { gsap } from 'gsap'
import { useGSAP } from '@gsap/react'
import { useApp } from '../lib/context.jsx'
import { Icon, BrandMark } from './Icons.jsx'
import { Chip } from './ui.jsx'
import { botChip, humanStatus } from '../lib/format.js'
import Particles from '../reactbits/Particles/Particles.jsx'
import { OverviewView } from '../views/OverviewView.jsx'
import { ConnectView } from '../views/ConnectView.jsx'
import { BroadcastView } from '../views/BroadcastView.jsx'
import { CommandsView } from '../views/CommandsView.jsx'
import { ConfigView } from '../views/ConfigView.jsx'
import { AccessView } from '../views/AccessView.jsx'
import { BackupsView } from '../views/BackupsView.jsx'
import { LogsView } from '../views/LogsView.jsx'
import { AuditView } from '../views/AuditView.jsx'
import { SettingsView } from '../views/SettingsView.jsx'

export const NAV_GROUPS = [
  {
    label: 'Operate',
    items: [
      { id: 'overview', label: 'Overview', icon: 'grid' },
      { id: 'connect', label: 'Connect', icon: 'qr' },
      { id: 'broadcast', label: 'Broadcast', icon: 'megaphone' },
      { id: 'logs', label: 'Live logs', icon: 'activity' },
    ],
  },
  {
    label: 'Configure',
    items: [
      { id: 'commands', label: 'Commands', icon: 'terminal' },
      { id: 'config', label: 'Configuration', icon: 'sliders' },
      { id: 'access', label: 'Access lists', icon: 'users' },
      { id: 'backups', label: 'Backups', icon: 'archive' },
    ],
  },
  {
    label: 'System',
    items: [
      { id: 'audit', label: 'Audit trail', icon: 'shield' },
      { id: 'settings', label: 'Settings', icon: 'settings' },
    ],
  },
]

export const VIEW_META = {
  overview: { title: 'Overview', subtitle: 'Live status of your assistant and control room' },
  connect: { title: 'Connect device', subtitle: 'Pair WhatsApp or WhatsApp Business with a code or QR, or manage the running session' },
  broadcast: { title: 'Broadcast', subtitle: 'Send one message to groups, custom targets or a single chat' },
  logs: { title: 'Live logs', subtitle: 'Stream bot and dashboard output in real time' },
  commands: { title: 'Commands', subtitle: 'Browse every command registered in the handler' },
  config: { title: 'Configuration', subtitle: 'Behaviour, branding and dashboard settings stored in runtime_config.json' },
  access: { title: 'Access lists', subtitle: 'Owners, premium tiers, partners and group rentals' },
  backups: { title: 'Backups', subtitle: 'Snapshot and restore runtime databases' },
  audit: { title: 'Audit trail', subtitle: 'Every privileged action taken through the dashboard' },
  settings: { title: 'Settings', subtitle: 'Account, password, environment health and session' },
}

const VIEW_COMPONENTS = {
  overview: OverviewView,
  connect: ConnectView,
  broadcast: BroadcastView,
  logs: LogsView,
  commands: CommandsView,
  config: ConfigView,
  access: AccessView,
  backups: BackupsView,
  audit: AuditView,
  settings: SettingsView,
}

export function Shell() {
  const app = useApp()
  const { bot, mock, socketConnected, route, navigate, logout } = app
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const shellRef = useRef(null)
  const viewRef = useRef(null)
  const meta = VIEW_META[route] || VIEW_META.overview
  const ActiveView = VIEW_COMPONENTS[route] || OverviewView
  const chip = botChip(bot)
  const username = (app.auth && app.auth.username) || (bot && bot.user && bot.user.name) || 'owner'
  const initial = String(username).slice(0, 1).toUpperCase()

  useEffect(() => { setSidebarOpen(false) }, [route])

  useEffect(() => {
    document.title = `${meta.title} · IBUKUN MD`
  }, [meta.title])

  useEffect(() => {
    if (!sidebarOpen) return undefined
    const onKey = (e) => { if (e.key === 'Escape') setSidebarOpen(false) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [sidebarOpen])

  useGSAP(() => {
    const el = viewRef.current
    if (!el) return
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduce) return
    gsap.fromTo(el, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.45, ease: 'power3.out', clearProps: 'transform,opacity' })
  }, { dependencies: [route], scope: shellRef })

  const activeLabel = (() => {
    for (const group of NAV_GROUPS) {
      const found = group.items.find((i) => i.id === route)
      if (found) return { group: group.label, label: found.label }
    }
    return { group: 'Operate', label: 'Overview' }
  })()

  return (
    <div className="shell" ref={shellRef}>
      <div className="ambient" aria-hidden="true">
        <Particles
          particleCount={110}
          particleSpread={16}
          speed={0.045}
          particleColors={['#c8ff3d', '#3ee6c4', '#ffffff']}
          moveParticlesOnHover={false}
          particleBaseSize={46}
          sizeRandomness={1.2}
          alphaParticles
          glow={0.35}
          twinkle={0.4}
          cameraDistance={22}
          disableRotation={false}
          opacity={0.5}
          clickBurst={false}
        />
      </div>

      <div
        className={`sidebar-overlay ${sidebarOpen ? 'show' : ''}`}
        onClick={() => setSidebarOpen(false)}
        aria-hidden="true"
      />
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`} aria-label="Main navigation">
        <div className="side-brand">
          <BrandMark size={38} />
          <div className="brand-text">
            <span className="brand-name">IBUKUN MD</span>
            <span className="brand-sub">CONTROL ROOM</span>
          </div>
          <button type="button" className="side-close" onClick={() => setSidebarOpen(false)} aria-label="Close navigation">
            <Icon name="x" size={17} />
          </button>
        </div>

        <nav className="side-nav" aria-label="Sections">
          {NAV_GROUPS.map((group) => (
            <div className="side-group" key={group.label}>
              <div className="side-label">{group.label}</div>
              {group.items.map((item) => {
                const active = route === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`nav-item ${active ? 'active' : ''}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => navigate(item.id)}
                  >
                    <span className="nav-icon"><Icon name={item.icon} size={17} /></span>
                    <span className="nav-label">{item.label}</span>
                    {item.id === 'connect' && bot && bot.status !== 'connected' ? <span className="nav-ping" aria-hidden="true" /> : null}
                  </button>
                )
              })}
            </div>
          ))}
        </nav>

        <div className="side-foot">
          <button type="button" className="side-status" onClick={() => navigate('connect')} title="Open device connection">
            <span className="side-status-top">
              <span className={`status-orb ${bot ? bot.status : 'stopped'}`} />
              <span className="side-status-text">
                <strong>{bot ? humanStatus(bot.status) : 'Not started'}</strong>
                <span>{mock ? 'Mock simulation' : bot && bot.running ? `Live bot${bot.pid ? ` · pid ${bot.pid}` : ''}` : 'Live bot process'}</span>
              </span>
            </span>
            <span className="side-status-bar"><i className={bot && bot.connected ? 'on' : ''} /></span>
          </button>
          <div className="side-account">
            <div className="avatar">{initial}</div>
            <div className="side-account-text">
              <div className="side-account-name">{username}</div>
              <div className="side-account-role">Dashboard owner</div>
            </div>
            <button type="button" className="icon-btn" onClick={logout} aria-label="Sign out" title="Sign out">
              <Icon name="logout" size={15} />
            </button>
          </div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <button type="button" className="menu-btn" onClick={() => setSidebarOpen(true)} aria-label="Open navigation">
            <Icon name="menu" size={19} />
          </button>
          <div className="topbar-title">
            <div className="topbar-crumb">
              <span>{activeLabel.group}</span>
              <Icon name="chevron-right" size={11} />
              <span className="topbar-crumb-current">{activeLabel.label}</span>
            </div>
            <h1>{meta.title}</h1>
            <p>{meta.subtitle}</p>
          </div>
          <div className="topbar-actions">
            {bot && bot.mock ? <Chip tone="mock" className="hide-sm">MOCK</Chip> : null}
            {bot && bot.connected && bot.user ? (
              <button type="button" className="topbar-device hide-md" onClick={() => navigate('connect')} title="Linked device">
                <span className="topbar-device-avatar"><Icon name="phone" size={13} /></span>
                <span className="topbar-device-text">
                  <strong>{bot.user.name || 'Linked device'}</strong>
                  <span>{bot.user.phone ? `+${bot.user.phone}` : bot.user.id || ''}</span>
                </span>
              </button>
            ) : null}
            <button type="button" className={`status-pill ${chip.cls}`} onClick={() => navigate('connect')} title="Bot status — open connect">
              <span className={`status-orb ${bot ? bot.status : 'stopped'}`} />
              <span>{chip.label}</span>
            </button>
            <span className={`live-pill ${socketConnected ? 'on' : 'off'}`} title="Realtime socket connection">
              <span className="live-dot" />
              {socketConnected ? 'LIVE' : 'OFFLINE'}
            </span>
          </div>
        </header>

        <main className="view" id="view" tabIndex={-1}>
          <div key={route} ref={viewRef} className="view-inner">
            <ActiveView />
          </div>
        </main>
      </div>
    </div>
  )
}
