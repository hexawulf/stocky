// Demo mode must never touch the real PocketBase session: not the in-memory
// authStore, not the "pocketbase_auth" key, not any other localStorage key.
// This runs the REAL stores (inventory, movements, auth) on top of the demo
// backend after the swap in src/lib/pb.js.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick } from 'vue'

const NOW = new Date('2026-12-02T10:00:00Z')

// a structurally valid JWT whose exp is in the past (an expired real session)
function jwt(exp) {
  const b64 = (o) => btoa(JSON.stringify(o)).replace(/=+$/, '')
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ id: 'realuser0000001', exp })}.sig`
}

const snapshot = () => JSON.stringify(Object.entries({ ...localStorage }).sort())

beforeEach(() => {
  vi.resetModules()
  localStorage.clear()
})
afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('authStore isolation (src/lib/pb.js useDemoBackend)', () => {
  it('swaps the live `pb` binding used by every store and api.js', async () => {
    const pbModule = await import('@/lib/pb.js')
    const real = pbModule.pb
    const { createDemoBackend } = await import('./backend.js')
    const { buildDemoFixtures } = await import('./fixtures.js')
    const fake = createDemoBackend(buildDemoFixtures(NOW))
    pbModule.useDemoBackend(fake)
    expect(pbModule.pb).toBe(fake)
    expect(pbModule.pb).not.toBe(real)
  })

  it('refuses to swap while a real session is valid', async () => {
    const pbModule = await import('@/lib/pb.js')
    pbModule.pb.authStore.save(jwt(Math.floor(Date.now() / 1000) + 3600), {
      id: 'realuser0000001',
    })
    const { createDemoBackend } = await import('./backend.js')
    const { buildDemoFixtures } = await import('./fixtures.js')
    expect(() => pbModule.useDemoBackend(createDemoBackend(buildDemoFixtures(NOW)))).toThrow(
      /signed in/,
    )
  })

  it.each([
    ['an expired real session', () => JSON.stringify({ token: jwt(1), record: { id: 'r1' } })],
    ['an empty token with a record', () => JSON.stringify({ token: '', record: { id: 'r2' } })],
    ['garbage', () => 'not json at all'],
  ])('leaves "pocketbase_auth" (%s) and every other key byte-identical', async (_label, value) => {
    localStorage.setItem('pocketbase_auth', value())
    localStorage.setItem('stocky.theme', 'dark')
    localStorage.setItem('stocky.fleetName', 'Mine')
    localStorage.setItem('unrelated', '{"keep":true}')
    const before = snapshot()

    const pbModule = await import('@/lib/pb.js')
    const real = pbModule.pb
    const save = vi.spyOn(real.authStore, 'save')
    const clear = vi.spyOn(real.authStore, 'clear')
    const fetchSpy = vi.spyOn(globalThis, 'fetch')

    const { bootDemoState } = await import('./boot.js')
    const { inventory } = await bootDemoState({ now: NOW })
    expect(inventory.status.value).toBe('ready')
    expect(inventory.parts.value.length).toBeGreaterThanOrEqual(25)

    // the movements list (History, Part detail) on the fake, with realtime
    const { useMovementList } = await import('@/stores/movements.js')
    const scope = effectScope()
    const list = scope.run(() => useMovementList(() => ({})))
    await list.start()
    expect(list.items.value.length).toBeGreaterThan(0)

    // preferences go to the in-memory overlay
    const prefs = await import('@/lib/prefs.js')
    prefs.setTheme('light')
    prefs.setFleetName('Demo changes it')
    expect(prefs.getTheme()).toBe('light')

    // a write attempt is refused without a request
    const api = await import('@/lib/api.js')
    await expect(api.recordMovement({ type: 'stock_in' })).rejects.toMatchObject({
      isDemoReadOnly: true,
    })

    await nextTick()
    scope.stop()
    await inventory.stop()

    expect(save).not.toHaveBeenCalled()
    expect(clear).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(snapshot()).toBe(before)
  })
})
