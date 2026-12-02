// The no-login demo (/demo, Stocky 1.4). Demo mode belongs to one page load:
// main.js turns it on when the document was loaded on /demo or /demo/…, and
// leaving the demo is always a full page load, so the signed-in app never
// shares memory with the demo. Everything else demo-specific lives in
// src/demo/ and is loaded lazily (a separate chunk).

export const DEMO_READ_ONLY_MESSAGE = 'Demo is read-only. Sign in to manage your own inventory.'
export const DEMO_BANNER_TEXT = 'Demo with sample data. Read-only, nothing is saved.'

let active = false

export function isDemoPath(pathname) {
  return pathname === '/demo' || String(pathname).startsWith('/demo/')
}

export function isDemoMode() {
  return active
}

export function setDemoMode(on) {
  active = !!on
}

// a real page load (no client-side navigation)
export function hardNavigate(path) {
  globalThis.location.assign(path)
}

// Exit demo, Sign in, or any route outside /demo
export function leaveDemo(path = '/welcome') {
  hardNavigate(path)
}
