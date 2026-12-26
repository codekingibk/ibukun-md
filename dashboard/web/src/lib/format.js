// Formatting helpers shared across the control room views.

export const pad2 = (n) => String(n).padStart(2, '0')

export const fmtNum = (n) => Number(n || 0).toLocaleString('en-US')

export function fmtBytes(n) {
  const v = Number(n || 0)
  if (v < 1024) return `${v} B`
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`
  return `${(v / (1024 * 1024)).toFixed(2)} MB`
}

export function fmtDuration(ms) {
  let s = Math.max(0, Math.floor(Number(ms || 0) / 1000))
  const d = Math.floor(s / 86400); s -= d * 86400
  const h = Math.floor(s / 3600); s -= h * 3600
  const m = Math.floor(s / 60); s -= m * 60
  if (d) return `${d}d ${h}h ${m}m`
  if (h) return `${h}h ${m}m ${s}s`
  if (m) return `${m}m ${s}s`
  return `${s}s`
}

export function fmtTime(ts) {
  if (!ts) return '—'
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return '—'
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
}

export function fmtDateTime(ts) {
  if (!ts) return '—'
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return '—'
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

export function relTime(ts) {
  if (!ts) return '—'
  const diff = Date.now() - Number(ts)
  if (!Number.isFinite(diff)) return '—'
  if (diff < 45000) return 'just now'
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`
  if (diff < 7 * 86400000) return `${Math.floor(diff / 86400000)}d ago`
  return fmtDateTime(ts).slice(0, 10)
}

export const humanStatus = (status) => ({
  stopped: 'Stopped',
  starting: 'Starting',
  pairing: 'Pairing',
  connected: 'Connected',
  disconnected: 'Disconnected',
  error: 'Error',
  stopping: 'Stopping',
}[status] || String(status || 'Unknown'))

export function botChip(snap) {
  if (!snap) return { cls: '', label: 'Bot unknown' }
  const s = snap.status
  const cls = s === 'connected' ? 'ok' : s === 'pairing' ? 'warn' : s === 'error' ? 'bad' : (s === 'starting' || s === 'stopping') ? 'info' : ''
  return { cls, label: humanStatus(s) }
}

export const getPath = (obj, key) => key.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj)

export const clone = (obj) => JSON.parse(JSON.stringify(obj ?? null))

export const debounce = (fn, ms = 250) => {
  let t = null
  const wrapped = (...args) => {
    clearTimeout(t)
    t = setTimeout(() => fn(...args), ms)
  }
  wrapped.cancel = () => clearTimeout(t)
  return wrapped
}

export async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch { /* fall through to execCommand */ }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  } catch {
    return false
  }
}

export const JID_RE = /^[^@\s]+@(s\.whatsapp\.net|g\.us|lid|newsletter|broadcast)$/
