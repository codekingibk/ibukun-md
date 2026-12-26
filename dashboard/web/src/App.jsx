import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { io } from 'socket.io-client'
import { api, setUnauthorizedHandler } from './lib/api.js'
import { AppProvider, ConfirmProvider, ToastProvider, useConfirm, useToast } from './lib/context.jsx'
import { emitLogEvent } from './lib/logBus.js'
import { AuthScreen } from './components/AuthScreen.jsx'
import { Shell } from './components/Shell.jsx'
import { BrandMark } from './components/Icons.jsx'
import Aurora from './reactbits/Aurora/Aurora.jsx'

export const VIEW_IDS = ['overview', 'connect', 'broadcast', 'logs', 'commands', 'config', 'access', 'backups', 'audit', 'settings']

function readRoute() {
  const raw = (window.location.hash || '#/overview').replace(/^#\/?/, '')
  const name = raw.split('?')[0]
  return VIEW_IDS.includes(name) ? name : 'overview'
}

function BootSplash() {
  return (
    <div className="boot-screen">
      <div className="boot-aurora" aria-hidden="true">
        <Aurora colorStops={['#c8ff3d', '#3ee6c4', '#1b3b2f']} amplitude={0.8} blend={0.6} speed={0.7} height={0.7} />
      </div>
      <div className="boot-card">
        <BrandMark size={54} />
        <div className="boot-label">Opening control room…</div>
      </div>
    </div>
  )
}

function AppInner() {
  const toast = useToast()
  const confirm = useConfirm()
  const [boot, setBoot] = useState({ phase: 'loading', error: '' })
  const [authMode, setAuthMode] = useState('login')
  const [auth, setAuth] = useState(null)
  const [bot, setBot] = useState(null)
  const [mock, setMock] = useState(false)
  const [socketConnected, setSocketConnected] = useState(false)
  const [route, setRoute] = useState(readRoute)
  const routeRef = useRef(route)
  routeRef.current = route
  const authRef = useRef(auth)
  authRef.current = auth
  const bootedRef = useRef(false)

  const bootUp = useCallback(async () => {
    setBoot({ phase: 'loading', error: '' })
    try {
      const status = await api.get('/api/auth/status')
      setMock(Boolean(status && status.mock))
      if (status && status.authenticated) {
        setAuth({ username: status.username || 'owner' })
        setAuthMode('login')
        setBoot({ phase: 'ready', error: '' })
      } else {
        setAuth(null)
        setAuthMode(status && status.configured ? 'login' : 'setup')
        setBoot({ phase: 'auth', error: '' })
      }
    } catch (err) {
      setBoot({ phase: 'error', error: (err && err.message) || 'Network error' })
    }
  }, [])

  useEffect(() => {
    if (bootedRef.current) return
    bootedRef.current = true
    bootUp()
  }, [bootUp])

  // Hash routing
  useEffect(() => {
    const onHash = () => setRoute(readRoute())
    window.addEventListener('hashchange', onHash)
    if (!window.location.hash || window.location.hash === '#' || window.location.hash === '#/') {
      try { window.history.replaceState(null, '', '#/overview') } catch { /* ignore */ }
    }
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const navigate = useCallback((name) => {
    if (!VIEW_IDS.includes(name)) return
    if (window.location.hash !== `#/${name}`) window.location.hash = `#/${name}`
    else setRoute(name)
  }, [])

  const expireSession = useCallback(() => {
    if (!authRef.current) return
    setAuth(null)
    setBot(null)
    setSocketConnected(false)
    setAuthMode('login')
    setBoot({ phase: 'auth', error: '' })
    toast('Session expired. Sign in again.', 'err')
  }, [toast])

  useEffect(() => {
    setUnauthorizedHandler(expireSession)
    return () => setUnauthorizedHandler(() => {})
  }, [expireSession])

  // Realtime socket while signed in
  useEffect(() => {
    if (!auth) return undefined
    let socket
    try {
      socket = io({ path: '/socket.io', withCredentials: true, transports: ['websocket', 'polling'] })
    } catch {
      return undefined
    }
    socket.on('connect', () => setSocketConnected(true))
    socket.on('disconnect', () => setSocketConnected(false))
    socket.on('connect_error', (err) => {
      setSocketConnected(false)
      if (err && err.message === 'unauthorized') expireSession()
    })
    socket.on('bot:state', (snap) => {
      if (!snap) return
      setBot(snap)
      setMock(Boolean(snap.mock))
    })
    socket.on('logs:snapshot', (logs) => emitLogEvent('snapshot', logs || []))
    socket.on('log', (entry) => emitLogEvent('log', entry))
    socket.on('bot:event', (evt) => {
      if (!evt || !evt.type) return
      if (evt.type === 'pairing_failed' && routeRef.current === 'connect') {
        toast(`Pairing failed: ${evt.reason || 'unknown reason'}`, 'err')
      }
    })
    return () => {
      socket.removeAllListeners()
      socket.disconnect()
      setSocketConnected(false)
    }
  }, [auth, expireSession, toast])

  const handleAuthenticated = useCallback(({ username, isSetup }) => {
    setAuth({ username: username || 'owner' })
    setBoot({ phase: 'ready', error: '' })
    if (!window.location.hash || window.location.hash === '#/' || window.location.hash === '#') {
      try { window.history.replaceState(null, '', '#/overview') } catch { /* ignore */ }
      setRoute('overview')
    }
    toast(isSetup ? 'Owner account created. Welcome to the control room.' : `Signed in as ${username || 'owner'}`, 'ok')
  }, [toast])

  const handleSetupConflict = useCallback(() => {
    setAuthMode('login')
    toast('Dashboard already configured — sign in instead.', 'info')
  }, [toast])

  const logout = useCallback(async () => {
    const ok = await confirm({
      title: 'Sign out?',
      body: 'You will need your username and password to get back into the control room. The bot keeps running.',
      confirmLabel: 'Sign out',
    })
    if (!ok) return
    try { await api.post('/api/auth/logout', {}) } catch { /* best effort */ }
    setAuth(null)
    setBot(null)
    setSocketConnected(false)
    setAuthMode('login')
    setBoot({ phase: 'auth', error: '' })
    toast('Signed out', 'info')
  }, [confirm, toast])

  const appValue = useMemo(() => ({
    auth,
    bot,
    setBot,
    mock,
    setMock,
    socketConnected,
    route,
    navigate,
    logout,
    toast,
  }), [auth, bot, mock, socketConnected, route, navigate, logout, toast])

  if (boot.phase === 'loading') return <BootSplash />

  if (boot.phase === 'error') {
    return (
      <div className="boot-screen">
        <div className="boot-aurora" aria-hidden="true">
          <Aurora colorStops={['#c8ff3d', '#3ee6c4', '#1b3b2f']} amplitude={0.8} blend={0.6} speed={0.7} height={0.7} />
        </div>
        <div className="boot-error-card">
          <BrandMark size={46} />
          <h2>Can&apos;t reach the dashboard server</h2>
          <p>{boot.error} — check that <code>node dashboard/server.js</code> is running, then try again.</p>
          <button type="button" className="btn btn-primary" onClick={bootUp}>Try again</button>
        </div>
      </div>
    )
  }

  if (boot.phase === 'auth' || !auth) {
    return (
      <AuthScreen
        mode={authMode}
        mock={mock}
        onAuthenticated={handleAuthenticated}
        onSetupConflict={handleSetupConflict}
        onSwitchMode={setAuthMode}
      />
    )
  }

  return (
    <AppProvider value={appValue}>
      <Shell />
    </AppProvider>
  )
}

export default function App() {
  return (
    <ToastProvider>
      <ConfirmProvider>
        <AppInner />
      </ConfirmProvider>
    </ToastProvider>
  )
}
