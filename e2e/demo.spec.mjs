// Author:      0xWulf
// Description: Playwright suite for the no-login /demo workspace (Stocky 1.4):
//              - the real UI on synthetic data with ZERO /api/* requests
//              - a banner on every demo page; writes refused with one info toast
//              - deep links (/demo/parts/<id>, /demo/fleet/<id>) and unknown paths
//              - leaving the demo (Exit demo, Sign in, full page load elsewhere)
//              - "pocketbase_auth" and every localStorage key byte-identical
//              - a signed-in user who opens /demo lands in the real app
//              - /welcome "Try the demo" CTA, 390 px layout
//              Runs against STOCKY_BASE_URL (scripts/test-e2e.sh sets it). The
//              signed-in case needs the throwaway superuser and skips without it.
//              With STOCKY_DEMO_SHOTS_DIR set, also writes light/dark 1440/390
//              screenshots there (never into the repo).
// Modified:    2026-12-02
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import PocketBase from 'pocketbase'
import { DEMO_SAMPLE } from '../src/demo/fixtures.js'

const BASE_URL = process.env.STOCKY_BASE_URL || 'http://127.0.0.1:8097'
const SHOTS_DIR = process.env.STOCKY_DEMO_SHOTS_DIR || ''
const READ_ONLY = 'Demo is read-only. Sign in to manage your own inventory.'
const BANNER = 'Demo with sample data. Read-only, nothing is saved.'

// every request the page makes, and the /api ones separately
function recordRequests(page) {
  const all = []
  page.on('request', (req) => all.push(new URL(req.url())))
  return {
    api: () => all.filter((u) => u.pathname === '/api' || u.pathname.startsWith('/api/')),
    crossOrigin: () =>
      all.filter(
        (u) => u.origin !== new URL(BASE_URL).origin && !['data:', 'blob:'].includes(u.protocol),
      ),
  }
}

async function expectDemoPage(page) {
  await expect(page.locator('[data-test="demo-banner"]')).toBeVisible()
  await expect(page.locator('[data-test="demo-banner"]')).toContainText(BANNER)
  await expect(page.locator('.brand')).toHaveText('Stocky')
}

const nav = (page, name) =>
  page.locator('nav[aria-label="Main"]').getByRole('link', { name: new RegExp(`^${name}\\b`) }) // Drift carries a count badge

test.describe('Stocky /demo workspace (no login)', () => {
  test('the real UI on sample data with zero /api requests', async ({ page }) => {
    const reqs = recordRequests(page)
    const pageErrors = []
    page.on('pageerror', (err) => pageErrors.push(String(err)))

    await page.goto('/demo')
    await expectDemoPage(page)
    await expect(page.locator('[data-test="fleet-view"]')).toBeVisible()
    await expect(page.locator('[data-host-card="demo-node-01"]')).toBeVisible()
    await expect(page.locator('[data-host-card]')).toHaveCount(5)
    await expect(page).toHaveURL(/\/demo$/)

    await nav(page, 'Stock').click()
    await expect(page.getByRole('heading', { name: 'Stock', level: 1 })).toBeVisible()
    await expectDemoPage(page)
    await expect(page).toHaveURL(/\/demo\/stock$/)

    await nav(page, 'Parts').click()
    await expect(page.getByRole('heading', { name: 'Parts', level: 1 })).toBeVisible()
    await expectDemoPage(page)
    const rows = page.locator('a[href^="/demo/parts/"]')
    expect(await rows.count()).toBeGreaterThanOrEqual(25)

    await rows.first().click()
    await expect(page).toHaveURL(/\/demo\/parts\/[a-z0-9]{15}$/)
    await expect(page.locator('h1')).toBeVisible()
    await expectDemoPage(page)

    await nav(page, 'History').click()
    await expect(page.getByRole('heading', { name: 'History', level: 1 })).toBeVisible()
    await expect(page.locator('.day').first()).toBeVisible()
    await expectDemoPage(page)

    await nav(page, 'Drift').click()
    await expect(page.getByRole('heading', { name: 'Drift Inbox', level: 1 })).toBeVisible()
    await expect(page.getByText('demo-node-03').first()).toBeVisible()
    await expectDemoPage(page)

    await page.locator('[data-test="top-settings"]').click()
    await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible()
    await expect(page.getByText('Demo account (sample data)')).toBeVisible()
    await expectDemoPage(page)

    await nav(page, 'Fleet').click()
    await page.locator('[data-host-card="demo-node-02"] a.host-link').click()
    await expect(page).toHaveURL(/\/demo\/fleet\/[a-z0-9]{15}$/)
    await expect(page.getByRole('heading', { name: 'demo-node-02', level: 1 })).toBeVisible()
    await expectDemoPage(page)

    await page.locator('[data-test="top-about"]').click()
    await expect(page.locator('[data-test="about-version"]')).toBeVisible()
    await page.keyboard.press('Escape')

    expect(reqs.api().map(String), 'no request may reach /api in demo mode').toEqual([])
    expect(reqs.crossOrigin().map(String)).toEqual([])
    expect(pageErrors).toEqual([])
  })

  test('writes are refused with one info toast, no error toast', async ({ page }) => {
    const reqs = recordRequests(page)
    await page.goto('/demo/parts/new')
    await expectDemoPage(page)
    await page.locator('#pf-name').fill('Demo write attempt')
    await page.locator('#pf-category').selectOption({ index: 1 })
    await page.getByRole('button', { name: 'Save' }).click()
    const toast = page.locator('.toast', { hasText: READ_ONLY })
    await expect(toast).toHaveCount(1)
    await expect(toast).not.toHaveClass(/error/)
    await expect(page.locator('.toast.error')).toHaveCount(0)
    await expect(page).toHaveURL(/\/demo\/parts\/new$/) // nothing was saved, the form stays

    // a second write elsewhere: still exactly one toast
    await page.goto('/demo/settings/sites')
    await expectDemoPage(page)
    await page.locator('header.head button.add').click()
    await page.locator('#ef-label').fill('Demo site')
    await page.locator('form.entry-form').getByRole('button', { name: 'Add' }).click()
    await expect(page.locator('.toast', { hasText: READ_ONLY })).toHaveCount(1)
    await expect(page.locator('.toast.error')).toHaveCount(0)

    expect(reqs.api().map(String)).toEqual([])
  })

  test('deep links load directly; unknown demo paths go to the demo home', async ({ page }) => {
    const reqs = recordRequests(page)
    await page.goto(`/demo/parts/${DEMO_SAMPLE.partId}`)
    await expectDemoPage(page)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(DEMO_SAMPLE.partName)

    await page.goto(`/demo/fleet/${DEMO_SAMPLE.hostId}`)
    await expectDemoPage(page)
    await expect(page.getByRole('heading', { name: DEMO_SAMPLE.hostLabel, level: 1 })).toBeVisible()

    await page.goto('/demo/parts')
    await expectDemoPage(page)
    await expect(page.getByRole('heading', { name: 'Parts', level: 1 })).toBeVisible()

    await page.goto('/demo/no-such-page')
    await expectDemoPage(page)
    await expect(page).toHaveURL(/\/demo$/)
    expect(reqs.api().map(String)).toEqual([])
  })

  test('leaving the demo switches it off (Exit demo, Sign in, a full load elsewhere)', async ({
    page,
  }) => {
    await page.goto('/demo/parts')
    await expectDemoPage(page)
    await page.locator('[data-test="demo-exit"]').click()
    await expect(page).toHaveURL(/\/welcome$/)
    await expect(page.locator('[data-test="landing-page"]')).toBeVisible()
    await expect(page.locator('[data-test="demo-banner"]')).toHaveCount(0)

    await page.goto('/demo')
    await expectDemoPage(page)
    await page.locator('[data-test="demo-signin"]').click()
    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByLabel('Email')).toBeVisible()
    await expect(page.locator('[data-test="demo-banner"]')).toHaveCount(0)

    // a full page load of an app path is the normal app: the guard asks for a session
    await page.goto('/demo/parts')
    await expectDemoPage(page)
    await page.goto('/parts')
    await expect(page).toHaveURL(/\/login\?redirect=/)
    await expect(page.locator('[data-test="demo-banner"]')).toHaveCount(0)
  })

  test('pocketbase_auth and every localStorage key stay byte-identical', async ({ page }) => {
    // an expired-session-shaped value and an empty-token value: neither may change
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
    const expired = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ id: 'sentinel0000001', exp: 1 })}.sig`
    for (const token of ['', expired]) {
      await page.goto('/welcome')
      await page.evaluate((t) => {
        localStorage.clear()
        localStorage.setItem(
          'pocketbase_auth',
          JSON.stringify({ token: t, record: { id: 'sentinel0000001', email: 'x' } }),
        )
        localStorage.setItem('stocky.theme', 'dark')
        localStorage.setItem('stocky.fleetName', 'Sentinel fleet')
        localStorage.setItem('unrelated.key', '{"keep":true}')
      }, token)
      const snap = () =>
        page.evaluate(() => JSON.stringify(Object.entries({ ...localStorage }).sort()))
      const before = await snap()

      await page.goto('/demo')
      await expectDemoPage(page)
      await page.locator('[data-test="top-theme"]').click() // dark -> light, in memory only
      await nav(page, 'Parts').click()
      await page.locator('a[href^="/demo/parts/"]').first().click()
      await page.locator('[data-test="top-settings"]').click()
      await page.locator('[data-test="theme-system"]').click()
      await page.goto(`/demo/fleet/${DEMO_SAMPLE.hostId}`)
      await expectDemoPage(page)
      expect(await snap(), `changed during the demo (token "${token.slice(0, 8)}")`).toBe(before)

      if (token === '') {
        // an empty token is left alone by the real app too, so check after leaving as well
        await page.locator('[data-test="demo-exit"]').click()
        await expect(page.locator('[data-test="landing-page"]')).toBeVisible()
        expect(await snap()).toBe(before)
      }
    }
  })

  test('a signed-in user who opens /demo lands in the real app', async ({ page }) => {
    const admin = new PocketBase(BASE_URL)
    try {
      await admin.collection('_superusers').authWithPassword('su@test.local', 'SuperPass123')
    } catch {
      test.skip(true, 'needs the throwaway superuser (scripts/test-e2e.sh)')
    }
    const email = `demo_signed_in_${Date.now()}@test.local`
    await admin.collection('users').create({
      email,
      password: 'UserPass123',
      passwordConfirm: 'UserPass123',
      seedPreset: 'standard',
    })
    await page.goto('/login')
    await page.getByLabel('Email').fill(email)
    await page.getByLabel('Password').fill('UserPass123')
    await page.getByRole('button', { name: /log in|sign in/i }).click()
    await expect(page.locator('.brand')).toHaveText('Stocky')

    await page.goto('/demo/parts')
    await expect(page.locator('[data-test="fleet-view"]')).toBeVisible()
    await expect(page).toHaveURL(new RegExp(`^${BASE_URL}/$`))
    await expect(page.locator('[data-test="demo-banner"]')).toHaveCount(0)
    await expect(page.locator('[data-host-card="demo-node-01"]')).toHaveCount(0)
  })

  test('/welcome offers "Try the demo" next to Sign in', async ({ page }) => {
    await page.goto('/welcome')
    const cta = page.locator('[data-test="landing-demo"]')
    await expect(cta).toBeVisible()
    await expect(cta).toHaveText('Try the demo')
    await expect(page.locator('[data-test="landing-signin"]')).toBeVisible()
    await cta.click()
    await expect(page).toHaveURL(/\/demo$/)
    await expectDemoPage(page)
  })

  test('390 px: no horizontal scroll on the demo pages, banner visible', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    for (const path of [
      '/demo',
      '/demo/stock',
      '/demo/parts',
      `/demo/parts/${DEMO_SAMPLE.partId}`,
      `/demo/fleet/${DEMO_SAMPLE.hostId}`,
      '/demo/history',
      '/demo/fleet/drift',
      '/demo/settings',
    ]) {
      await page.goto(path)
      await expectDemoPage(page)
      await expect(page.locator('main h1').first()).toBeVisible()
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      )
      expect(overflow, `${path} overflows at 390px`).toBeLessThanOrEqual(0)
    }
  })

  test('screenshots (STOCKY_DEMO_SHOTS_DIR)', async ({ page }) => {
    test.skip(!SHOTS_DIR, 'set STOCKY_DEMO_SHOTS_DIR to capture')
    test.setTimeout(180_000)
    mkdirSync(SHOTS_DIR, { recursive: true })
    const pages = [
      ['fleet', '/demo', '[data-test="fleet-view"]'],
      ['parts', '/demo/parts', 'main h1'],
      ['part-detail', `/demo/parts/${DEMO_SAMPLE.partId}`, 'main h1'],
      ['history', '/demo/history', '.day'],
      ['welcome-cta', '/welcome', '[data-test="landing-demo"]'],
    ]
    for (const theme of ['light', 'dark']) {
      for (const [w, h] of [
        [1440, 900],
        [390, 844],
      ]) {
        await page.setViewportSize({ width: w, height: h })
        await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
        for (const [name, path, ready] of pages) {
          await page.goto(path)
          await expect(page.locator(ready).first()).toBeVisible()
          await page.waitForTimeout(150)
          await page.screenshot({ path: join(SHOTS_DIR, `${name}-${w}-${theme}.png`) })
        }
      }
    }
  })
})
