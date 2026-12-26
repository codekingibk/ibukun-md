// Thin fetch wrapper for the IBUKUN MD dashboard API.
// Adds the CSRF header on state-changing requests and surfaces server errors.

let unauthorizedHandler = () => {}

export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = typeof fn === 'function' ? fn : () => {}
}

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.data = data
  }
}

async function request(method, path, body) {
  const opts = { method, credentials: 'same-origin', headers: {} }
  if (method !== 'GET') {
    opts.headers['X-Requested-With'] = 'ibukun-dashboard'
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json'
      opts.body = JSON.stringify(body)
    }
  }
  let res
  try {
    res = await fetch(path, opts)
  } catch {
    throw new ApiError('Network error — is the dashboard server running?', 0, null)
  }
  let data = null
  try {
    data = await res.json()
  } catch {
    data = null
  }
  if (!res.ok) {
    const err = new ApiError((data && data.error) || `Request failed (${res.status})`, res.status, data)
    if (res.status === 401 && !path.startsWith('/api/auth/')) unauthorizedHandler()
    throw err
  }
  return data
}

export const api = {
  get: (path) => request('GET', path),
  post: (path, body) => request('POST', path, body === undefined ? {} : body),
  patch: (path, body) => request('PATCH', path, body),
  del: (path, body) => request('DELETE', path, body === undefined ? {} : body),
}

export function qs(params) {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(params || {})) {
    if (v !== undefined && v !== null && v !== '') p.set(k, v)
  }
  const s = p.toString()
  return s ? `?${s}` : ''
}
