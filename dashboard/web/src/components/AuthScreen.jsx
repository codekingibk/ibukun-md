import React, { useRef, useState } from 'react'
import { gsap } from 'gsap'
import { useGSAP } from '@gsap/react'
import { api } from '../lib/api.js'
import { useToast } from '../lib/context.jsx'
import { Icon, BrandMark } from './Icons.jsx'
import Aurora from '../reactbits/Aurora/Aurora.jsx'
import SplitText from '../reactbits/SplitText/SplitText.jsx'
import BlurText from '../reactbits/BlurText/BlurText.jsx'
import GradientText from '../reactbits/GradientText/GradientText.jsx'
import StarBorder from '../reactbits/StarBorder/StarBorder.jsx'
import SpecularButton from '../reactbits/SpecularButton/SpecularButton.jsx'
import ShinyText from '../reactbits/ShinyText/ShinyText.jsx'

const FEATURES = [
  ['qr', 'Pair by code or QR', 'Link a WhatsApp device in seconds, right from the browser.'],
  ['megaphone', 'Broadcast & send', 'Message every group, a picked list, or a single chat.'],
  ['terminal', '2,000+ commands', 'Search and copy any command registered by the handler.'],
  ['activity', 'Live logs & backups', 'Stream output in real time and snapshot your data.'],
]

export function AuthScreen({ mode = 'login', mock = false, onAuthenticated, onSetupConflict }) {
  const isSetup = mode === 'setup'
  const toast = useToast()
  const rootRef = useRef(null)
  const [username, setUsername] = useState(isSetup ? 'admin' : '')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [peek, setPeek] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useGSAP(() => {
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduce) return
    gsap.from('.auth-feature', { y: 18, opacity: 0, duration: 0.65, stagger: 0.08, ease: 'power3.out', delay: 0.25 })
    gsap.from('.auth-card-star', { y: 28, opacity: 0, scale: 0.97, duration: 0.8, ease: 'power3.out', delay: 0.1 })
    gsap.from('.auth-panel .auth-form-row', { y: 14, opacity: 0, duration: 0.5, stagger: 0.06, ease: 'power2.out', delay: 0.35 })
  }, { scope: rootRef })

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    const user = username.trim()
    if (!user) return setError('Enter your username.')
    if (!password) return setError('Enter your password.')
    if (isSetup) {
      if (!/^[A-Za-z0-9_.-]{3,32}$/.test(user)) {
        return setError('Username must be 3–32 characters using letters, numbers, dots, underscores or dashes.')
      }
      if (password.length < 8 || password.length > 200) return setError('Password must be 8–200 characters.')
      if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return setError('Password must include at least one letter and one number.')
      if (password !== confirm) return setError('Passwords do not match.')
    }
    setBusy(true)
    try {
      const data = isSetup
        ? await api.post('/api/auth/setup', { username: user, password })
        : await api.post('/api/auth/login', { username: user, password })
      setBusy(false)
      onAuthenticated({ username: (data && data.username) || user, isSetup })
    } catch (err) {
      setBusy(false)
      if (isSetup && err && err.status === 409) {
        onSetupConflict()
        return
      }
      const message = (err && err.message) || 'Something went wrong'
      setError(message)
      if (err && err.status !== 429) toast(message, 'err')
    }
  }

  return (
    <div className="auth-screen" ref={rootRef}>
      <div className="auth-bg" aria-hidden="true">
        <Aurora
          colorStops={['#c8ff3d', '#3ee6c4', '#182b25']}
          amplitude={1}
          blend={0.62}
          speed={0.75}
          height={0.72}
          glow={0.7}
          brightness={0.95}
        />
      </div>
      <div className="auth-veil" aria-hidden="true" />
      <div className="auth-noise" aria-hidden="true" />

      <div className="auth-layout">
        <section className="auth-hero" aria-label="Introduction">
          <div className="auth-brand">
            <BrandMark size={42} />
            <div className="auth-brand-text">
              <span className="auth-brand-name">
                <ShinyText text="IBUKUN MD" color="#e8f0e6" shineColor="#c8ff3d" speed={3.5} shineWidth={60} />
              </span>
              <span className="auth-brand-sub">CONTROL ROOM</span>
            </div>
          </div>

          <div className="auth-hero-copy">
            <div className="eyebrow">
              <span className="pulse-dot" />
              <span>PRIVATE COMMAND DECK</span>
              {mock ? <span className="eyebrow-tag">SIMULATION</span> : null}
            </div>
            <h1 className="auth-headline">
              <SplitText
                text="Pair, command,"
                tag="span"
                className="auth-headline-line"
                splitType="chars"
                delay={42}
                duration={0.9}
                ease="power4.out"
                from={{ opacity: 0, y: 44, rotateX: -60 }}
                to={{ opacity: 1, y: 0, rotateX: 0 }}
                textAlign="left"
                threshold={0}
              />
              <span className="auth-headline-line auth-headline-grad">
                <GradientText colors={['#c8ff3d', '#7df5d3', '#e9ffb0', '#c8ff3d']} animationSpeed={5} yoyo glow={0} direction="right" scale={2}>
                  control everything.
                </GradientText>
              </span>
            </h1>
            <BlurText
              text="Link a WhatsApp device, broadcast to groups, tune behaviour and watch every log line as it happens — all from one private control room."
              delay={22}
              animateBy="words"
              direction="bottom"
              className="auth-lead"
              stepDuration={0.28}
            />
          </div>

          <div className="auth-features">
            {FEATURES.map(([ic, title, text]) => (
              <div className="auth-feature" key={title}>
                <span className="auth-feature-icon"><Icon name={ic} size={17} /></span>
                <div>
                  <strong>{title}</strong>
                  <span>{text}</span>
                </div>
              </div>
            ))}
          </div>

          <div className="auth-foot">
            <span><Icon name="lock" size={13} /> Local-first · binds to 127.0.0.1 by default</span>
            <span><Icon name="shield" size={13} /> HttpOnly · SameSite session cookie</span>
          </div>
        </section>

        <section className="auth-panel" aria-label={isSetup ? 'Create owner account' : 'Sign in'}>
          <StarBorder
            as="div"
            className="auth-card-star"
            color="#c8ff3d"
            trailColor="#3ee6c4"
            duration={5}
            thickness={1}
            radius={26}
            backgroundColor="#0a0f13"
            glow={0.35}
          >
            <div className="auth-card">
              <div className="auth-steps" aria-hidden="true">
                <span className={`auth-step-dot ${isSetup ? 'active' : ''}`} />
                <span className="auth-step-dot active" />
              </div>
              <div className="auth-card-head">
                <span className="auth-card-icon"><Icon name={isSetup ? 'user' : 'key'} size={20} /></span>
                <div>
                  <span className="auth-card-kicker">{isSetup ? 'FIRST RUN' : 'WELCOME BACK'}</span>
                  <h2>{isSetup ? 'Create the owner account' : 'Sign in to the control room'}</h2>
                </div>
              </div>
              <p className="auth-card-lead">
                {isSetup
                  ? 'This dashboard is unclaimed. The first account you create owns it and can pair the bot.'
                  : 'Enter the owner credentials for this IBUKUN MD control room.'}
              </p>

              {error ? (
                <div className="note-box bad auth-error" role="alert">
                  <Icon name="alert" size={16} />
                  <div>{error}</div>
                </div>
              ) : null}

              <form id="auth-form" className="auth-form" onSubmit={submit} noValidate autoComplete="on">
                <div className="field auth-form-row">
                  <label htmlFor="auth-username">
                    Username
                    {isSetup ? <span className="hint">3–32 chars · letters, numbers, . _ -</span> : null}
                  </label>
                  <input
                    className="input"
                    id="auth-username"
                    name="username"
                    type="text"
                    autoComplete="username"
                    spellCheck="false"
                    autoCapitalize="off"
                    required
                    maxLength={32}
                    placeholder="admin"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                  />
                </div>
                <div className="field auth-form-row">
                  <label htmlFor="auth-password">
                    Password
                    {isSetup ? <span className="hint">8+ chars · letters and numbers</span> : null}
                  </label>
                  <div className="input-with-action">
                    <input
                      className="input"
                      id="auth-password"
                      name="password"
                      type={peek ? 'text' : 'password'}
                      autoComplete={isSetup ? 'new-password' : 'current-password'}
                      required
                      maxLength={200}
                      placeholder="••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                    <button
                      type="button"
                      className="input-action"
                      onClick={() => setPeek((v) => !v)}
                      aria-label={peek ? 'Hide password' : 'Show password'}
                      title={peek ? 'Hide password' : 'Show password'}
                    >
                      <Icon name={peek ? 'eye-off' : 'eye'} size={16} />
                    </button>
                  </div>
                </div>
                {isSetup ? (
                  <div className="field auth-form-row">
                    <label htmlFor="auth-confirm">Confirm password</label>
                    <input
                      className="input"
                      id="auth-confirm"
                      name="confirm"
                      type={peek ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      maxLength={200}
                      placeholder="Repeat the password"
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                    />
                  </div>
                ) : null}
                <div className="auth-form-row auth-submit-row">
                  <SpecularButton
                    type="submit"
                    size="md"
                    radius={14}
                    className="auth-submit"
                    tint="#c8ff3d"
                    tintOpacity={1}
                    textColor="#07100a"
                    baseColor="#c8ff3d"
                    lineColor="#f2ffd0"
                    idleIntensity={0.5}
                    intensity={1.4}
                    glow={0.5}
                    disabled={busy}
                  >
                    {busy ? (isSetup ? 'Creating account…' : 'Signing in…') : (isSetup ? 'Create account & open control room' : 'Sign in')}
                    {!busy ? <Icon name="arrow-right" size={16} /> : null}
                  </SpecularButton>
                </div>
              </form>

              <p className="auth-card-foot">
                {isSetup
                  ? 'Credentials are stored locally as a salted scrypt hash.'
                  : 'Sessions last 7 days unless you sign out or change the password.'}
              </p>
            </div>
          </StarBorder>
          <div className="auth-trust">
            <span><Icon name="shield" size={13} /> Encrypted at rest</span>
            <span className="dot-sep" />
            <span>v2.0</span>
            <span className="dot-sep" />
            <span>IBUKUN MD</span>
          </div>
        </section>
      </div>
    </div>
  )
}
