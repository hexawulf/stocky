#!/usr/bin/env node
// Author:      0xWulf
// Description: Dependency-free loopback HTTP proxy for the e2e suite
//              (scripts/test-e2e.sh). It forwards every request to the
//              throwaway PocketBase upstream verbatim (streaming, so SSE
//              realtime keeps working), and injects the PRODUCTION CSP into
//              every text/html response so e2e/csp-a11y.spec.mjs can prove the
//              app actually works under the policy the live deployment
//              enforces. It also answers POST /csp-report itself: 204, with
//              each report (plus a timestamp) appended as one JSON object per
//              line to the file named by CSP_REPORTS_FILE.
//
//              Nothing here is production code; it exists only so CSP changes
//              are validated against the real policy, not just a green suite.
// Usage:       node scripts/csp-proxy.mjs [port] [upstream-url] [reports-file]
//              (falls back to CSP_PROXY_PORT / CSP_UPSTREAM_URL | STOCKY_BASE_URL /
//               CSP_REPORTS_FILE from the environment)
// Modified:    2026-11-22
import http from 'node:http'
import { appendFileSync } from 'node:fs'

// The production deployment's enforced policy, verbatim.
const PRODUCTION_CSP =
  "default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https://cloudflareinsights.com; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'"

// Same policy, plus same-origin violation reporting so the suite can prove
// the reporting path works. report-uri stays a path — never a third-party
// endpoint, e2e or otherwise.
const CSP_HEADER = `${PRODUCTION_CSP}; report-uri /csp-report`

const [, , argPort, argUpstream, argReportsFile] = process.argv
const port = Number(argPort || process.env.CSP_PROXY_PORT || 8096)
const upstreamRaw = String(
  argUpstream || process.env.CSP_UPSTREAM_URL || process.env.STOCKY_BASE_URL || '',
)
const reportsFile = String(argReportsFile || process.env.CSP_REPORTS_FILE || '')

if (!upstreamRaw) {
  console.error('[csp-proxy] an upstream URL is required (argv or CSP_UPSTREAM_URL/STOCKY_BASE_URL)')
  process.exit(2)
}
if (!reportsFile) {
  console.error('[csp-proxy] a reports file is required (argv or CSP_REPORTS_FILE)')
  process.exit(2)
}

const upstream = new URL(upstreamRaw)
const log = (...args) => console.log(`[csp-proxy ${new Date().toISOString()}]`, ...args)

// hop-by-hop framing headers: handled by Node itself on both legs
const HOP_BY_HOP = ['connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer']

const server = http.createServer((req, res) => {
  const path = new URL(req.url, 'http://127.0.0.1')

  // The browser POSTs CSP violation reports here (report-uri is a same-origin
  // path, so they land on the proxy, not on PocketBase).
  if (req.method === 'POST' && path.pathname === '/csp-report') {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('error', () => {})
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8')
      let report
      try {
        report = JSON.parse(body)
      } catch {
        report = { parseError: body }
      }
      try {
        appendFileSync(reportsFile, `${JSON.stringify({ timestamp: Date.now(), ...report })}\n`)
      } catch (err) {
        log(`could not append report to ${reportsFile}:`, err.message)
      }
      res.writeHead(204)
      res.end()
    })
    return
  }

  // Everything else: stream straight through to the upstream PocketBase.
  const headers = { ...req.headers }
  headers.host = upstream.host
  for (const h of HOP_BY_HOP) delete headers[h]

  const upstreamReq = http.request(
    new URL(req.url, upstream),
    { method: req.method, headers },
    (upstreamRes) => {
      const outHeaders = { ...upstreamRes.headers }
      const contentType = String(upstreamRes.headers['content-type'] || '')
      if (contentType.toLowerCase().startsWith('text/html')) {
        outHeaders['content-security-policy'] = CSP_HEADER
      }
      for (const h of HOP_BY_HOP) delete outHeaders[h]
      res.writeHead(upstreamRes.statusCode || 502, outHeaders)
      // pipe, never buffer: SSE keeps its stream
      upstreamRes.pipe(res)
      upstreamRes.on('error', () => res.destroy())
    },
  )
  upstreamReq.on('error', (err) => {
    log('upstream error:', err.message)
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain' })
    res.end('csp-proxy: upstream unreachable')
  })
  req.pipe(upstreamReq)
  req.on('error', () => upstreamReq.destroy())
})

server.on('error', (err) => {
  console.error(`[csp-proxy] could not listen on 127.0.0.1:${port}:`, err.message)
  process.exit(1)
})

server.listen(port, '127.0.0.1', () => {
  log(`listening on http://127.0.0.1:${port}, upstream ${upstream.origin}, reports -> ${reportsFile}`)
})
