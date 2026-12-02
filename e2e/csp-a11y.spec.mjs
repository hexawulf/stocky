// Author:      0xWulf
// Description: Playwright Chromium suite that runs the app BEHIND THE
//              PRODUCTION CSP (scripts/csp-proxy.mjs injects it into every
//              HTML response and collects violation reports), so CSP changes
//              are validated by the policy itself, not just by a green suite.
//              Base URL for everything in this file is STOCKY_CSP_URL (the
//              proxy), never STOCKY_BASE_URL. Also covers axe accessibility
//              (wcag2a/2aa/21a/21aa) and mobile 390x844 overflow.
//              Requires STOCKY_CSP_URL + CSP_REPORTS_FILE (set by
//              scripts/test-e2e.sh); skipped otherwise.
// Modified:    2026-11-22
import { existsSync, readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import PocketBase from 'pocketbase'
import AxeBuilder from '@axe-core/playwright'
import { DEMO_SAMPLE } from '../src/demo/fixtures.js'

const BASE_URL = process.env.STOCKY_BASE_URL || 'http://127.0.0.1:8097'
const CSP_URL = process.env.STOCKY_CSP_URL || ''
const REPORTS_FILE = process.env.CSP_REPORTS_FILE || ''

test.skip(
  !CSP_URL || !REPORTS_FILE,
  'needs STOCKY_CSP_URL and CSP_REPORTS_FILE — run via scripts/test-e2e.sh',
)

// Violation reports the proxy appended since `since` (ms epoch). One JSON
// object per line, each carrying the proxy's own `timestamp` field.
function reportsSince(since) {
  if (!existsSync(REPORTS_FILE)) return []
  return readFileSync(REPORTS_FILE, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line)
      } catch {
        return null
      }
    })
    .filter((r) => r && (r.timestamp ?? 0) >= since)
}

// Seed an isolated user via the superuser (same pattern as smoke.spec.mjs).
async function seedUser() {
  const admin = new PocketBase(BASE_URL)
  await admin.collection('_superusers').authWithPassword('su@test.local', 'SuperPass123')
  const email = `csp_${Date.now()}_${Math.floor(Math.random() * 1e6)}@test.local`
  await admin.collection('users').create({
    email,
    password: 'UserPass123',
    passwordConfirm: 'UserPass123',
    seedPreset: 'standard',
  })
  return email
}

// The no-login demo (/demo, Stocky 1.4): the main demo pages, by path.
const DEMO_PAGES = [
  ['/demo', '[data-test="fleet-view"]'],
  ['/demo/stock', 'main h1'],
  ['/demo/parts', 'main h1'],
  [`/demo/parts/${DEMO_SAMPLE.partId}`, 'main h1'],
  [`/demo/fleet/${DEMO_SAMPLE.hostId}`, 'main h1'],
  ['/demo/history', '.day'],
  ['/demo/fleet/drift', 'main h1'],
  ['/demo/settings', 'main h1'],
]

// Documented axe exclusion list: violations that ALREADY exist on main and are
// merely recorded here, not fixed by this suite. Entries are `${ruleId}@${css}`
// where `css` selects the KNOWN violating element in the page; a reported node
// is excluded ONLY when the element axe flagged matches that selector (axe's
// own generated target varies, e.g. `.active` vs `.router-link-exact-active`
// on the same link). Any other violating node, of any rule, fails the test.
// src/ is identical to the branch HEAD, so everything here pre-exists on main.
const KNOWN_A11Y_VIOLATIONS = {
  // Landing hero's .eyebrow chip ("PocketBase + Vue 3 · Single multi-arch
  // Docker container", LandingView.vue): var(--color-accent) text on
  // var(--color-accent-soft), below the 4.5:1 contrast ratio.
  '/welcome': ['color-contrast@.eyebrow'],
  // The active sidebar/nav tab's label span (AppShell.vue `.tab.active`):
  // var(--color-accent) text on var(--color-accent-soft) — the same
  // accent-on-accent-soft pattern. Present on every signed-in view.
  '/': ['color-contrast@nav.nav .tab.active > span:nth-child(2)'],
  '/parts': ['color-contrast@nav.nav .tab.active > span:nth-child(2)'],
  '/settings': ['color-contrast@nav.nav .tab.active > span:nth-child(2)'],
  // The /demo pages (Stocky 1.4) are the first axe run with DATA on screen
  // (the signed-in checks above use an empty account), so they surface more
  // pre-existing contrast problems in components that exist on main. Recorded
  // here, light and dark combined; each one is a known element, not a page.
  ...Object.fromEntries(
    DEMO_PAGES.map(([path]) => [
      `demo:${path}`,
      [
        'color-contrast@nav.nav .tab.active > span:nth-child(2)',
        'color-contrast@.periph-chip', // FleetView GPU / HAT / NIC chips
        'color-contrast@.tl-badge', // HostDetailView timeline badges
        'color-contrast@.badge', // History "Undone" badge
        'color-contrast@.row.undone *', // MovementRow: undone rows are faded
        'color-contrast@.chip', // PartDetailView category chip
        'link-in-text-block@a[href*="record?type=stock_in"]', // Stock empty-site link (dark)
      ],
    ]),
  ),
}

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

// Run axe on the settled page; -> violations that are not in
// KNOWN_A11Y_VIOLATIONS[name] (matched against the flagged element).
async function novelAxeViolations(page, name) {
  // transitions/animations off so axe measures a settled page
  await page.addStyleTag({
    content: '* { transition: none !important; animation: none !important; }',
  })
  const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze()
  const allow = KNOWN_A11Y_VIOLATIONS[name] || []
  const novel = []
  for (const v of results.violations) {
    const knownSelectors = allow
      .filter((entry) => entry.startsWith(`${v.id}@`))
      .map((entry) => entry.slice(v.id.length + 1))
    for (const node of v.nodes) {
      const target = node.target.join(' ')
      const known = knownSelectors.length
        ? await page.evaluate(
            ({ sel, selectors }) => {
              try {
                const el = document.querySelector(sel)
                return !!el && selectors.some((s) => el.matches(s))
              } catch {
                return false
              }
            },
            { sel: target, selectors: knownSelectors },
          )
        : false
      if (!known) novel.push(`${v.id} (${v.impact}) on ${target}: ${v.help}`)
    }
  }
  return novel
}

async function analyzeAxe(page, name) {
  const novel = await novelAxeViolations(page, name)
  const allow = KNOWN_A11Y_VIOLATIONS[name] || []
  expect(
    novel.length,
    `axe violations on ${name}: ${novel.join('; ')} (allowlisted: ${JSON.stringify(allow)})`,
  ).toBe(0)
}

test.describe('Stocky CSP & accessibility suite (behind the production CSP)', () => {
  test.use({ baseURL: CSP_URL })

  test('full signed-in session under the production CSP', async ({ page }) => {
    test.setTimeout(120_000)
    const runStart = Date.now()

    // Collect securitypolicyviolation events on EVERY document of the session
    // (persisted across navigations, since the listener is re-armed by
    // addInitScript per document and the accumulated array survives in
    // sessionStorage).
    await page.addInitScript(() => {
      try {
        window.__cspViolations = JSON.parse(sessionStorage.getItem('__cspViolations') || '[]')
      } catch {
        window.__cspViolations = []
      }
      document.addEventListener('securitypolicyviolation', (e) => {
        window.__cspViolations.push({ directive: e.effectiveDirective, uri: e.blockedURI })
        sessionStorage.setItem('__cspViolations', JSON.stringify(window.__cspViolations))
      })
    })

    const email = await seedUser()

    // Log in through the real UI
    await page.goto('/login')
    await page.getByLabel('Email').fill(email)
    await page.getByLabel('Password').fill('UserPass123')
    await page.getByRole('button', { name: /log in|sign in/i }).click()
    await expect(page.locator('.brand')).toHaveText('Stocky')

    // /fleet renders (empty state on a fresh account). The export button is
    // disabled without hosts, and /api/stocky/demo-fleet refuses accounts that
    // already have parts, so the demo fleet is loaded FIRST — through the
    // real UI — to give the export dialog something to export.
    await page.goto('/fleet')
    await expect(page.locator('[data-test="fleet-view"]')).toBeVisible()
    await expect(page.locator('[data-test="empty-fleet"]')).toBeVisible()
    await page.locator('[data-test="load-demo-fleet"]').click()
    await expect(page.locator('[data-host-card="sbc-node-01"]')).toBeVisible()

    // Parts -> add a part (name, category, unit) through the real form
    const partName = `CSP e2e spacer ${Date.now()}`
    await page.locator('nav[aria-label="Main"]').getByRole('link', { name: 'Parts' }).click()
    await expect(page.getByRole('heading', { name: 'Parts' })).toBeVisible()
    await page.getByLabel('New part').click()
    await expect(page.getByRole('heading', { name: 'New part' })).toBeVisible()
    await page.locator('#pf-name').fill(partName)
    await page.locator('#pf-category').selectOption({ label: 'Storage' })
    await page.locator('#pf-unit').selectOption('pcs')
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByRole('heading', { name: partName })).toBeVisible()
    await expect(page.locator('.toast .message')).toHaveText('Part added')

    // Record view: stock_in of that part into a location
    await page.locator('nav[aria-label="Main"]').getByRole('link', { name: 'Record' }).click()
    await expect(page.getByRole('heading', { name: 'Record' })).toBeVisible()
    await page.locator('#rec-part').fill(partName)
    await page
      .locator('.picker .options [role="option"]', { hasText: partName })
      .first()
      .click()
    await page.locator('#rec-to').selectOption({ label: 'Lab Rack' })
    await page.getByRole('button', { name: 'Record', exact: true }).click()
    await expect(page.locator('.toast .message', { hasText: 'Recorded' })).toHaveText('Recorded')

    // Back to /fleet (now the demo fleet), open the export dialog and download
    const downloadReady = page.waitForEvent('download', { timeout: 15_000 }).catch(() => null)
    await page.goto('/fleet')
    await expect(page.locator('[data-host-card="sbc-node-01"]')).toBeVisible()
    await page.locator('[data-test="open-export"]').click()
    await expect(page.locator('[data-test="fleet-export-dialog"]')).toBeVisible()
    await page.locator('[data-test="export-download"]').click()
    const download = await downloadReady
    expect(download, 'the export dialog should trigger a file download').not.toBeNull()
    expect(download.suggestedFilename()).toMatch(/\.svg$/)
    await expect(page.locator('[data-test="fleet-export-dialog"] .status')).toContainText(
      'Downloaded',
    )
    await page.locator('[data-test="export-close"]').click()

    // About dialog
    await page.locator('[data-test="top-about"]').click()
    await expect(page.locator('[data-test="about-version"]')).toBeVisible()

    // The whole session must have produced ZERO CSP violations: none observed
    // in the page, and none reported through the proxy's report-uri.
    const violations = await page.evaluate(() => window.__cspViolations)
    expect(
      violations,
      `securitypolicyviolation events observed during the session: ${JSON.stringify(violations)}`,
    ).toEqual([])

    const reported = reportsSince(runStart)
    expect(
      reported,
      `unexpected CSP violation reports at ${REPORTS_FILE}: ${JSON.stringify(reported)}`,
    ).toEqual([])
  })

  test('negative control: a violation IS reported', async ({ page }) => {
    const runStart = Date.now()
    await page.goto('/welcome')
    await expect(page.locator('[data-test="landing-page"]')).toBeVisible()

    await page.evaluate(() => {
      window.__cspViolations = []
      document.addEventListener('securitypolicyviolation', (e) => {
        window.__cspViolations.push({ directive: e.effectiveDirective, uri: e.blockedURI })
      })
    })

    // connect-src 'self' must block this fetch, fire a page-side event, AND
    // make the browser POST a report to /csp-report on the proxy.
    await page.evaluate(() => fetch('https://example.com/').catch(() => {}))

    const violations = await page.evaluate(() => window.__cspViolations)
    expect(
      violations,
      'the cross-origin fetch must fire a securitypolicyviolation event',
    ).toEqual(expect.arrayContaining([expect.objectContaining({ directive: 'connect-src' })]))

    // the proxy must gain a report line within ~5 s
    await expect
      .poll(async () => reportsSince(runStart).length, { timeout: 5_000 })
      .toBeGreaterThan(0)
  })

  test('axe: wcag2a/2aa/21a/21aa on landing, sign-in and the main views', async ({ page }) => {
    test.setTimeout(180_000)
    await page.emulateMedia({ reducedMotion: 'reduce' })

    const analyze = (name) => analyzeAxe(page, name)

    // Signed out: landing and sign-in
    await page.goto('/welcome')
    await expect(page.locator('[data-test="landing-page"]')).toBeVisible()
    await analyze('/welcome')

    await page.goto('/login')
    await expect(page.getByLabel('Email')).toBeVisible()
    await analyze('/login')

    // Sign in through the real UI, then the main views
    const email = await seedUser()
    await page.getByLabel('Email').fill(email)
    await page.getByLabel('Password').fill('UserPass123')
    await page.getByRole('button', { name: /log in|sign in/i }).click()
    await expect(page.locator('.brand')).toHaveText('Stocky')

    await page.goto('/')
    await expect(page.locator('[data-test="fleet-view"]')).toBeVisible()
    await analyze('/')

    await page.goto('/parts')
    await expect(page.getByRole('heading', { name: 'Parts' })).toBeVisible()
    await analyze('/parts')

    await page.goto('/settings')
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
    await analyze('/settings')
  })

  test('no horizontal scroll at 390px', async ({ page }) => {
    const email = await seedUser()
    await page.setViewportSize({ width: 390, height: 844 })

    await page.goto('/login')
    await page.getByLabel('Email').fill(email)
    await page.getByLabel('Password').fill('UserPass123')
    await page.getByRole('button', { name: /log in|sign in/i }).click()
    await expect(page.locator('.brand')).toHaveText('Stocky')

    const views = [
      { path: '/', wait: page.locator('[data-test="fleet-view"]') },
      { path: '/parts', wait: page.getByRole('heading', { name: 'Parts' }) },
      { path: '/settings', wait: page.getByRole('heading', { name: 'Settings' }) },
    ]
    for (const view of views) {
      await page.goto(view.path)
      await expect(view.wait).toBeVisible()
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      )
      expect(overflow, `${view.path} overflows at 390px`).toBeLessThanOrEqual(0)
    }
  })

  test('the no-login /demo under the production CSP: zero violations, zero /api', async ({
    page,
  }) => {
    test.setTimeout(120_000)
    const runStart = Date.now()
    const api = []
    page.on('request', (req) => {
      const u = new URL(req.url())
      if (u.pathname === '/api' || u.pathname.startsWith('/api/')) api.push(req.url())
    })
    await page.addInitScript(() => {
      try {
        window.__cspViolations = JSON.parse(sessionStorage.getItem('__cspViolations') || '[]')
      } catch {
        window.__cspViolations = []
      }
      document.addEventListener('securitypolicyviolation', (e) => {
        window.__cspViolations.push({ directive: e.effectiveDirective, uri: e.blockedURI })
        sessionStorage.setItem('__cspViolations', JSON.stringify(window.__cspViolations))
      })
    })

    // in through the landing CTA, then every main demo page by full load
    await page.goto('/welcome')
    await page.locator('[data-test="landing-demo"]').click()
    await expect(page.locator('[data-test="demo-banner"]')).toBeVisible()
    for (const [path, ready] of DEMO_PAGES) {
      await page.goto(path)
      await expect(page.locator('[data-test="demo-banner"]')).toBeVisible()
      await expect(page.locator(ready).first()).toBeVisible()
    }
    // in-app navigation, the command palette, the About dialog and a refused write
    await page.locator('nav[aria-label="Main"]').getByRole('link', { name: 'Parts' }).click()
    await page.locator('[data-test="top-cmd"]').click()
    await expect(page.locator('[data-test="cmd-dialog"]')).toBeVisible()
    await page.keyboard.press('Escape')
    await page.locator('[data-test="top-about"]').click()
    await expect(page.locator('[data-test="about-version"]')).toBeVisible()
    await page.keyboard.press('Escape')
    await page.goto('/demo/parts/new')
    await page.locator('#pf-name').fill('CSP demo write')
    await page.locator('#pf-category').selectOption({ index: 1 })
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.locator('.toast', { hasText: 'Demo is read-only.' })).toHaveCount(1)

    const violations = await page.evaluate(() => window.__cspViolations)
    expect(violations, `CSP violations in the demo: ${JSON.stringify(violations)}`).toEqual([])
    expect(reportsSince(runStart)).toEqual([])
    expect(api, 'the demo must not call /api').toEqual([])
  })

  for (const theme of ['light', 'dark']) {
    test(`axe: wcag2a/2aa/21a/21aa on the main /demo pages (${theme})`, async ({ page }) => {
      test.setTimeout(180_000)
      await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme })
      // every page first, then one assertion, so a run lists all findings
      const findings = []
      for (const [path, ready] of DEMO_PAGES) {
        await page.goto(path)
        await expect(page.locator('[data-test="demo-banner"]')).toBeVisible()
        await expect(page.locator(ready).first()).toBeVisible()
        for (const f of await novelAxeViolations(page, `demo:${path}`)) findings.push(`${path}: ${f}`)
      }
      await page.goto('/welcome')
      await expect(page.locator('[data-test="landing-demo"]')).toBeVisible()
      for (const f of await novelAxeViolations(page, '/welcome')) findings.push(`/welcome: ${f}`)
      expect(findings, `axe on /demo (${theme}):\n${findings.join('\n')}`).toEqual([])
    })
  }
})
