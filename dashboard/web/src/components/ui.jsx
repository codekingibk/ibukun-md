import React from 'react'
import SpotlightCard from '../reactbits/SpotlightCard/SpotlightCard.jsx'
import { Icon } from './Icons.jsx'
import { fmtTime } from '../lib/format.js'

export function Card({ className = '', children, spotlightColor = '#c8ff3d', ...rest }) {
  return (
    <SpotlightCard
      className={`card ${className}`}
      spotlightColor={spotlightColor}
      spotlightSize={320}
      intensity={0.16}
      borderGlow={0.55}
      {...rest}
    >
      {children}
    </SpotlightCard>
  )
}

export function CardHead({ icon, title, subtitle, children, className = '' }) {
  return (
    <div className={`card-head ${className}`}>
      <div className="card-head-text">
        <h3>{icon ? <Icon name={icon} size={16} /> : null}{title}</h3>
        {subtitle ? <p>{subtitle}</p> : null}
      </div>
      {children ? <div className="card-head-extra">{children}</div> : null}
    </div>
  )
}

export function Chip({ tone = '', dot = true, children, className = '', title }) {
  return (
    <span className={`chip ${tone} ${className}`} title={title}>
      {dot ? <span className="dot" /> : null}
      {children}
    </span>
  )
}

export function NoteBox({ tone = '', icon = 'info', children, className = '' }) {
  return (
    <div className={`note-box ${tone} ${className}`} role={tone === 'bad' ? 'alert' : undefined}>
      <Icon name={icon} size={16} />
      <div className="note-box-body">{children}</div>
    </div>
  )
}

export function EmptyState({ icon = 'info', title, children, action, className = '' }) {
  return (
    <div className={`empty ${className}`}>
      <span className="empty-icon"><Icon name={icon} size={24} /></span>
      <strong>{title}</strong>
      {children ? <div className="empty-copy">{children}</div> : null}
      {action ? <div className="empty-action">{action}</div> : null}
    </div>
  )
}

export function Spinner({ size = 16, className = '' }) {
  return <span className={`spinner ${className}`} style={{ width: size, height: size }} aria-hidden="true" />
}

export function Switch({ checked, onChange, label, disabled = false, id }) {
  return (
    <button
      type="button"
      id={id}
      role="switch"
      aria-checked={checked ? 'true' : 'false'}
      aria-label={label}
      disabled={disabled}
      className={`switch ${checked ? 'on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-knob" />
    </button>
  )
}

export function IconButton({ icon, label, onClick, className = '', size = 16, disabled = false, title, type = 'button' }) {
  return (
    <button type={type} className={`icon-btn ${className}`} aria-label={label} title={title || label} onClick={onClick} disabled={disabled}>
      <Icon name={icon} size={size} />
    </button>
  )
}

const LEVELS = ['info', 'success', 'warn', 'error', 'debug']

export function LogLine({ entry }) {
  const e = entry || {}
  const levelRaw = String(e.level || 'info').toLowerCase()
  const level = LEVELS.includes(levelRaw) ? levelRaw : 'info'
  const source = String(e.source || 'bot').toLowerCase()
  return (
    <div className={`log-line ${level}`} data-log-id={e.id != null ? e.id : ''}>
      <span className="log-ts">{fmtTime(e.ts)}</span>
      <span className={`log-src src-${source}`}>{source}</span>
      <span className="log-msg">{e.text || ''}</span>
    </div>
  )
}

export function KeyValue({ rows, className = '' }) {
  return (
    <dl className={`kv ${className}`}>
      {rows.map(([k, v]) => (
        <div className="kv-row" key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  )
}

export function SegTabs({ tabs, value, onChange, className = '', ariaLabel = 'Sections' }) {
  return (
    <div className={`seg-tabs ${className}`} role="tablist" aria-label={ariaLabel}>
      {tabs.map((t) => {
        const active = t.key === value
        return (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={active ? 'true' : 'false'}
            className={`seg-tab ${active ? 'active' : ''}`}
            onClick={() => onChange(t.key)}
          >
            {t.icon ? <Icon name={t.icon} size={14} /> : null}
            <span>{t.label}</span>
            {t.count !== undefined ? <span className="seg-count">{t.count}</span> : null}
          </button>
        )
      })}
    </div>
  )
}
