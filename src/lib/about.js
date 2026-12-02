// What the About dialog shows (spec §4). The version comes from package.json
// at build time (vite.config.js `define`); the release date sits next to it.
/* global __APP_VERSION__ */

export const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev'
export const RELEASE_DATE = 'December 2026'

export const TAGLINE = "Know what's in your machines, and what's in stock."

// [label, value]: keep in step with package.json and the Dockerfile
export const STACK = [
  ['Backend', 'PocketBase 0.40.6 (Go, SQLite), JS hooks and server routes'],
  ['Realtime', 'PocketBase SSE subscriptions'],
  ['Frontend', 'Vue 3, Vite, vue-router'],
  ['State', 'plain composables (no Pinia)'],
  ['Styling', 'hand-written CSS with theme tokens (light/dark)'],
  ['Testing', 'Vitest, @vue/test-utils, happy-dom, API suites, Playwright E2E'],
  ['Discovery', 'stocky-collect.sh v2.2.0 (Bash, read-only, push/pull)'],
  ['Packaging', 'multi-arch Docker image (amd64/arm64), Alpine, non-root'],
]

// The release that "What's new in <version>" describes: bump it and the list
// with package.json (src/lib/about.test.js fails otherwise).
export const WHATS_NEW_FOR = '1.3'
export const WHATS_NEW = [
  'Published security audit with all Critical/High findings fixed: sign-in and password-reset rate limits, scoped and expiring ingest tokens, server-managed host telemetry',
  'Attested releases: multi-arch image with SBOM, SHA256SUMS and a GitHub artifact attestation, gated on fixable CRITICAL and HIGH Trivy findings',
  'Collector 2.2: native macOS hosts (Intel and Apple Silicon) and the real Windows hardware behind WSL2',
  'CSP-validated end-to-end tests and axe WCAG 2.1 AA checks in CI; Vue 3.5 stable',
]

export const CONTACT = {
  author: 'Erling Wulf Weinreich (0xWulf)',
  email: 'dev@0xwulf.dev',
}

const REPO = 'https://github.com/hexawulf/stocky'
export const LINKS = [
  { label: 'GitHub repository', href: REPO },
  { label: 'Docker Hub', href: 'https://hub.docker.com/r/0xwulf/stocky' },
  { label: 'Technical spec', href: `${REPO}/blob/main/spec.md` },
  { label: 'Licence: MIT', href: `${REPO}/blob/main/LICENSE` },
]

// "Stocky v0.1.0 · PocketBase 0.40.4 · schema 1791072010 · preset example ·
// realtime connected · online"; unknown server facts read "unknown"
export function diagnosticsLine({ version, pocketbase, schema, preset, realtime, online }) {
  return [
    `Stocky v${version}`,
    `PocketBase ${pocketbase || 'unknown'}`,
    `schema ${schema || 'unknown'}`,
    `preset ${preset || 'standard'}`,
    `realtime ${realtime ? 'connected' : 'disconnected'}`,
    online ? 'online' : 'offline',
  ].join(' · ')
}
