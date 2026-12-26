// Tiny pub/sub so socket log events reach whichever view is listening.
const listeners = new Set()

export function onLogEvent(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function emitLogEvent(type, payload) {
  for (const fn of listeners) {
    try { fn(type, payload) } catch { /* listener errors must not break the socket */ }
  }
}
