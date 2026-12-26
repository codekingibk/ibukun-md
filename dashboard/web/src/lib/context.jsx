import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../components/Icons.jsx'

// ------------------------------------------------------------- app context
const AppContext = createContext(null)

export function AppProvider({ value, children }) {
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp() {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used inside AppProvider')
  return ctx
}

// ------------------------------------------------------------------ toasts
const ToastContext = createContext(() => {})

export function useToast() {
  return useContext(ToastContext)
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const seq = useRef(0)
  const timers = useRef(new Map())

  const remove = useCallback((id) => {
    setToasts((list) => list.filter((t) => t.id !== id))
    const timer = timers.current.get(id)
    if (timer) {
      clearTimeout(timer)
      timers.current.delete(id)
    }
  }, [])

  const toast = useCallback((message, type = 'info', timeout = 4200) => {
    const id = ++seq.current
    const entry = { id, message: String(message ?? ''), type }
    setToasts((list) => [...list.slice(-4), entry])
    const timer = setTimeout(() => remove(id), timeout)
    timers.current.set(id, timer)
    return id
  }, [remove])

  useEffect(() => () => {
    for (const timer of timers.current.values()) clearTimeout(timer)
    timers.current.clear()
  }, [])

  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div className="toasts" aria-live="assertive" aria-atomic="false">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.type}`} role="status">
            <span className="toast-icon">
              <Icon name={t.type === 'ok' ? 'check' : t.type === 'err' ? 'alert' : 'info'} size={16} />
            </span>
            <div className="toast-body">{t.message}</div>
            <button type="button" className="toast-close" onClick={() => remove(t.id)} aria-label="Dismiss notification">
              <Icon name="x" size={13} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

// ----------------------------------------------------------------- confirm
const ConfirmContext = createContext(null)

export function useConfirm() {
  return useContext(ConfirmContext)
}

export function ConfirmProvider({ children }) {
  const [request, setRequest] = useState(null)
  const okRef = useRef(null)
  const requestRef = useRef(null)
  requestRef.current = request

  const confirm = useCallback((opts = {}) => new Promise((resolve) => {
    setRequest({
      title: opts.title || 'Are you sure?',
      body: opts.body ?? null,
      confirmLabel: opts.confirmLabel || 'Confirm',
      cancelLabel: opts.cancelLabel || 'Cancel',
      danger: Boolean(opts.danger),
      resolve,
    })
  }), [])

  const close = useCallback((value) => {
    const req = requestRef.current
    setRequest(null)
    if (req && typeof req.resolve === 'function') req.resolve(value)
  }, [])

  useEffect(() => {
    if (!request) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        close(false)
      }
    }
    document.addEventListener('keydown', onKey)
    const t = setTimeout(() => { if (okRef.current) okRef.current.focus() }, 30)
    return () => {
      document.removeEventListener('keydown', onKey)
      clearTimeout(t)
    }
  }, [request, close])

  const value = useMemo(() => ({ confirm, close, request }), [confirm, close, request])

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {request && (
        <div className="modal-root" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) close(false) }}>
          <div className={`modal ${request.danger ? 'modal-danger' : ''}`} role="dialog" aria-modal="true" aria-labelledby="confirm-title">
            <div className="modal-glyph" aria-hidden="true">
              <Icon name={request.danger ? 'alert' : 'info'} size={20} />
            </div>
            <h3 id="confirm-title">{request.title}</h3>
            <div className="modal-body">{request.body}</div>
            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" data-modal="cancel" onClick={() => close(false)}>
                {request.cancelLabel}
              </button>
              <button
                type="button"
                ref={okRef}
                className={`btn ${request.danger ? 'btn-danger' : 'btn-primary'}`}
                data-modal="ok"
                onClick={() => close(true)}
              >
                {request.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  )
}
