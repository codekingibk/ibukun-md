import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../lib/api.js'
import { useApp, useToast } from '../lib/context.jsx'
import { fmtDateTime, fmtNum } from '../lib/format.js'
import { Icon } from '../components/Icons.jsx'
import { Card, CardHead, Chip, EmptyState, NoteBox, Spinner } from '../components/ui.jsx'

export function SettingsView() {
  const { socketConnected, logout, auth } = useApp()
  const toast = useToast()
  const [profile, setProfile] = useState(null)
  const [env, setEnv] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirmPw, setConfirmPw] = useState('')
  const [pwError, setPwError] = useState('')
  const [pwBusy, setPwBusy] = useState(false)

  const load = useCallback(async () => {
    const [profileRes, envRes] = await Promise.all([api.get('/api/profile'), api.get('/api/env')])
    setProfile(profileRes || {})
    setEnv((envRes && envRes.env) || { items: [], configuredCount: 0, totalCount: 0, envFileExists: false })
    setLoadError('')
  }, [])

  useEffect(() => {
    let alive = true
    setLoading(true)
    load().catch((err) => {
      if (alive) setLoadError((err && err.message) || 'Could not load settings')
    }).finally(() => {
      if (alive) setLoading(false)
    })
    return () => { alive = false }
  }, [load])

  const username = (profile && profile.username) || (auth && auth.username) || 'owner'
  const initial = String(username).slice(0, 1).toUpperCase()

  const envItems = useMemo(() => (env && Array.isArray(env.items) ? env.items : []), [env])
  const total = env ? Number(env.totalCount) || envItems.length : 0
  const configured = env ? Number(env.configuredCount) || envItems.filter((i) => i.configured).length : 0
  const percent = total ? Math.round((configured / total) * 100) : 0

  const groups = useMemo(() => {
    const map = new Map()
    for (const it of envItems) {
      const g = it.group || 'Other'
      if (!map.has(g)) map.set(g, [])
      map.get(g).push(it)
    }
    return [...map.entries()]
  }, [envItems])

  const updatePassword = async (e) => {
    e.preventDefault()
    if (pwBusy) return
    setPwError('')
    if (!current) { setPwError('Enter your current password.'); focus('pw-current'); return }
    if (next.length < 8 || next.length > 200) { setPwError('New password must be 8–200 characters.'); focus('pw-new'); return }
    if (!/[A-Za-z]/.test(next) || !/[0-9]/.test(next)) {
      setPwError('New password must include at least one letter and one number.')
      focus('pw-new')
      return
    }
    if (next !== confirmPw) { setPwError('New password and confirmation do not match.'); focus('pw-confirm'); return }
    if (next === current) { setPwError('New password must be different from the current password.'); focus('pw-new'); return }
    setPwBusy(true)
    try {
      await api.post('/api/auth/password', { currentPassword: current, newPassword: next })
      setCurrent('')
      setNext('')
      setConfirmPw('')
      toast('Password updated — other sessions were signed out', 'ok', 5000)
      try {
        const fresh = await api.get('/api/profile')
        if (fresh) setProfile(fresh)
      } catch { /* keep the previous profile row */ }
    } catch (err) {
      setPwError((err && err.message) || 'Could not update the password')
    } finally {
      setPwBusy(false)
    }
  }

  const focus = (id) => {
    const el = document.getElementById(id)
    if (el) el.focus()
  }

  if (loading) {
    return (
      <div className="stack">
        <div className="grid grid-sidebar">
          <div className="skeleton" style={{ height: 320 }} />
          <div className="skeleton" style={{ height: 320 }} />
        </div>
        <div className="skeleton" style={{ height: 260 }} />
      </div>
    )
  }

  if (loadError || !profile || !env) {
    return (
      <Card>
        <NoteBox tone="bad" icon="alert">
          <strong>Could not load settings.</strong> {loadError || 'Unknown error'}
          <div style={{ marginTop: 12 }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => { setLoading(true); setLoadError(''); load().catch((err) => setLoadError(err.message || 'Could not load settings')).finally(() => setLoading(false)) }}
            >
              Try again
            </button>
          </div>
        </NoteBox>
      </Card>
    )
  }

  return (
    <div className="stack settings-view">
      <div className="grid grid-sidebar settings-top">
        <Card>
          <CardHead icon="user" title="Owner account" subtitle="The single account allowed into this control room" />
          <div className="settings-identity">
            <div className="avatar avatar-lg">{initial}</div>
            <div>
              <div className="settings-username">{username}</div>
              <div className="small muted">Dashboard owner</div>
            </div>
          </div>
          <dl className="kv">
            <div className="kv-row"><dt>Account created</dt><dd>{profile.configuredAt ? fmtDateTime(profile.configuredAt) : '—'}</dd></div>
            <div className="kv-row"><dt>Password updated</dt><dd id="st-pw-updated">{profile.updatedAt ? fmtDateTime(profile.updatedAt) : '—'}</dd></div>
            <div className="kv-row"><dt>Dashboard version</dt><dd className="mono">v{profile.dashboardVersion || '—'}</dd></div>
            <div className="kv-row"><dt>Session</dt><dd>Browser cookie · 7 days</dd></div>
            <div className="kv-row"><dt>Realtime</dt><dd><span className={`inline-dot ${socketConnected ? 'on' : ''}`} /> {socketConnected ? 'Socket connected' : 'Socket offline'}</dd></div>
          </dl>
          <NoteBox className="settings-note">
            The dashboard binds to <code className="mono">127.0.0.1</code> by default. Set <code className="mono">DASHBOARD_API_TOKEN</code> only if you need token access for scripts.
          </NoteBox>
          <div className="row settings-signout">
            <button type="button" className="btn btn-ghost" id="st-logout" onClick={logout}>
              <Icon name="logout" size={14} /> Sign out
            </button>
          </div>
        </Card>

        <Card>
          <CardHead icon="lock" title="Change password" subtitle="Updating your password signs out every other session" />
          <form id="pw-form" className="stack pw-form" onSubmit={updatePassword} noValidate>
            <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />
            <div className="field">
              <label htmlFor="pw-current">Current password</label>
              <input
                className="input"
                id="pw-current"
                type="password"
                autoComplete="current-password"
                maxLength={200}
                value={current}
                onChange={(e) => { setCurrent(e.target.value); if (pwError) setPwError('') }}
              />
            </div>
            <div className="field">
              <label htmlFor="pw-new">New password <span className="hint">8–200 chars · letters and numbers</span></label>
              <input
                className="input"
                id="pw-new"
                type="password"
                autoComplete="new-password"
                maxLength={200}
                value={next}
                onChange={(e) => { setNext(e.target.value); if (pwError) setPwError('') }}
              />
            </div>
            <div className="field">
              <label htmlFor="pw-confirm">Confirm new password</label>
              <input
                className="input"
                id="pw-confirm"
                type="password"
                autoComplete="new-password"
                maxLength={200}
                value={confirmPw}
                onChange={(e) => { setConfirmPw(e.target.value); if (pwError) setPwError('') }}
              />
            </div>
            {pwError ? (
              <div id="pw-error" className="note-box bad" role="alert">
                <Icon name="alert" size={15} />
                <div>{pwError}</div>
              </div>
            ) : null}
            <div className="row">
              <button type="submit" className="btn btn-primary" id="pw-save" disabled={pwBusy}>
                {pwBusy ? <Spinner size={14} /> : <Icon name="key" size={14} />}
                {pwBusy ? 'Updating…' : 'Update password'}
              </button>
            </div>
          </form>
        </Card>
      </div>

      <Card>
        <CardHead
          icon="key"
          title="Environment health"
          subtitle={<span>Optional API keys and integrations loaded from <code className="mono">.env</code> when the bot starts</span>}
        >
          <Chip tone={percent === 100 ? 'ok' : percent > 0 ? 'warn' : ''}>{fmtNum(configured)} / {fmtNum(total)} configured</Chip>
        </CardHead>
        <div className="progress env-progress"><i style={{ width: `${percent}%` }} /></div>
        <div className="small muted env-blurb">
          {percent}% of tracked integrations have a value. Missing keys only disable their related commands — the bot itself still runs. Values are never displayed here, only whether a key is present.
        </div>
        {!env.envFileExists ? (
          <NoteBox tone="warn" icon="alert" className="env-warn">
            <strong>No <code className="mono">.env</code> file found.</strong> Copy <code className="mono">.env.example</code> to <code className="mono">.env</code>, fill in the keys you use, then restart the bot.
          </NoteBox>
        ) : null}

        {groups.length ? groups.map(([group, list]) => {
          const have = list.filter((i) => i.configured).length
          return (
            <div className="env-group" key={group}>
              <div className="row-between env-group-head">
                <h4>{group}</h4>
                <span className="small faint mono">{fmtNum(have)} / {fmtNum(list.length)}</span>
              </div>
              <div className="env-grid">
                {list.map((it) => (
                  <div className={`env-item ${it.configured ? 'ok' : ''}`} key={it.key} title={`${it.key} — ${it.configured ? 'configured' : 'missing'}`}>
                    <span className="env-dot" />
                    <div className="env-item-text">
                      <strong>{it.label || it.key}</strong>
                      <code className="mono">{it.key}</code>
                      <span>{it.hint || (it.configured ? 'Configured' : 'Not set — optional')}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )
        }) : (
          <EmptyState icon="key" title="No integrations tracked" />
        )}
      </Card>
    </div>
  )
}
