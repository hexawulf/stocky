// The in-browser demo backend (/demo): it answers the PocketBase SDK calls the
// signed-in UI makes (PLAN A-1) from synthetic fixtures, refuses every write,
// never sends a request and never touches the real auth store.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDemoBackend, isDemoReadOnlyError } from './backend.js'
import { buildDemoFixtures } from './fixtures.js'
import { describeError } from '@/lib/errors.js'
import { DEMO_READ_ONLY_MESSAGE } from '@/lib/demo-mode.js'
import { useToast } from '@/stores/toast.js'

const NOW = new Date('2026-12-02T10:00:00Z')

let fx
let onRefuse
let pb
let fetchSpy

beforeEach(() => {
  fx = buildDemoFixtures(NOW)
  onRefuse = vi.fn()
  pb = createDemoBackend(fx, { onRefuse })
  fetchSpy = vi.spyOn(globalThis, 'fetch')
})

afterEach(() => {
  expect(fetchSpy).not.toHaveBeenCalled()
  vi.restoreAllMocks()
  const { toasts } = useToast()
  toasts.value = []
})

describe('reads (getFullList / getList)', () => {
  it('lists every record of the inventory collections', async () => {
    for (const c of ['parts', 'locations', 'hosts', 'categories']) {
      const list = await pb.collection(c).getFullList({ batch: 500 })
      expect(list.map((r) => r.id).sort()).toEqual(fx[c].map((r) => r.id).sort())
    }
  })

  it('hands out copies, so a view cannot change the fixtures', async () => {
    const [p] = await pb.collection('parts').getFullList()
    p.name = 'changed'
    p.spare.x = 99
    const again = await pb.collection('parts').getFullList()
    expect(again.find((r) => r.id === p.id).name).not.toBe('changed')
    expect(again.find((r) => r.id === p.id).spare.x).toBeUndefined()
  })

  it('pages movements newest first (History: getList(page, 50, -date,-created))', async () => {
    const first = await pb.collection('movements').getList(1, 50, { sort: '-date,-created' })
    expect(first.page).toBe(1)
    expect(first.perPage).toBe(50)
    expect(first.totalItems).toBe(fx.movements.length)
    expect(first.totalPages).toBe(Math.ceil(fx.movements.length / 50))
    expect(first.items).toHaveLength(Math.min(50, fx.movements.length))
    const keys = first.items.map((m) => `${m.date} ${m.created}`)
    expect([...keys].sort().reverse()).toEqual(keys)
    const second = await pb.collection('movements').getList(2, 50, { sort: '-date,-created' })
    expect(second.items).toHaveLength(Math.max(0, fx.movements.length - 50))
    const ids = new Set([...first.items, ...second.items].map((m) => m.id))
    expect(ids.size).toBe(fx.movements.length)
  })

  it('evaluates the filters the app builds with pb.filter()', async () => {
    const part = fx.movements[0].part
    const byPart = await pb.collection('movements').getList(1, 1, {
      filter: pb.filter('part = {:part}', { part }),
      fields: 'id',
    })
    expect(byPart.totalItems).toBe(fx.movements.filter((m) => m.part === part).length)

    const lab = fx.locations.find((l) => l.kind === 'site').id
    const placeFilter = pb.filter(
      '(fromLocation = {:place} || fromHost = {:place} || toLocation = {:place} || toHost = {:place}) && type = {:type} && date >= {:from} && date <= {:to}',
      { place: lab, type: 'stock_in', from: '2026-09-01', to: '2026-12-31' },
    )
    const placed = await pb.collection('movements').getFullList({ filter: placeFilter })
    const expected = fx.movements.filter(
      (m) =>
        [m.fromLocation, m.fromHost, m.toLocation, m.toHost].includes(lab) &&
        m.type === 'stock_in' &&
        m.date >= '2026-09-01' &&
        m.date <= '2026-12-31',
    )
    expect(placed.map((m) => m.id).sort()).toEqual(expected.map((m) => m.id).sort())
    expect(expected.length).toBeGreaterThan(0)
  })

  it('evaluates OR lists, raw quoted filters and :length', async () => {
    const reversal = fx.movements.find((m) => m.reverses)
    expect(reversal).toBeTruthy()
    const ids = fx.movements.slice(0, 40).map((m) => m.id)
    const params = {}
    const expr = ids.map((id, i) => ((params[`r${i}`] = id), `reverses = {:r${i}}`)).join(' || ')
    const found = await pb.collection('movements').getFullList({
      filter: pb.filter(`${expr} || reverses = {:x}`, { ...params, x: reversal.reverses }),
      fields: 'id,reverses',
    })
    expect(found.map((m) => m.id)).toContain(reversal.id)

    const host = fx.hosts[0].id
    const units = await pb
      .collection('units')
      .getFullList({ sort: 'serialKey', filter: `host = "${host}" && status = "installed"` })
    expect(units.length).toBeGreaterThan(0)
    expect(units.every((u) => u.host === host && u.status === 'installed')).toBe(true)
    const keys = units.map((u) => u.serialKey)
    expect([...keys].sort()).toEqual(keys)

    const quiet = await pb.collection('imports').getFullList({ filter: 'movements:length = 0' })
    expect(quiet.every((i) => i.movements.length === 0)).toBe(true)
    expect(quiet.length).toBeGreaterThan(0)

    const drift = await pb
      .collection('pending_snapshots')
      .getFullList({ sort: '-created', filter: 'status = "drift_pending"' })
    expect(drift.length).toBeGreaterThan(0)
  })

  it('expands units on movements (expand: "units")', async () => {
    const withUnits = fx.movements.find((m) => m.units.length)
    expect(withUnits).toBeTruthy()
    const res = await pb.collection('movements').getList(1, 500, { expand: 'units' })
    const m = res.items.find((x) => x.id === withUnits.id)
    expect(m.expand.units.map((u) => u.id)).toEqual(withUnits.units)
    expect(m.expand.units[0].serial).toMatch(/^DEMO-/)
  })

  it('fails loudly on filter syntax it does not understand', async () => {
    await expect(pb.collection('parts').getFullList({ filter: 'name ~ "ssd"' })).rejects.toThrow(
      /demo filter/,
    )
  })

  it('answers the About route with demo facts', async () => {
    const about = await pb.send('/api/stocky/about', { method: 'GET' })
    expect(about.pocketbase).toMatch(/demo/i)
    expect(about.schema).toMatch(/demo/i)
  })

  it('confirms its own session (authRefresh) without a request', async () => {
    const res = await pb.collection('users').authRefresh()
    expect(res.record.id).toBe(fx.user.id)
    expect(pb.authStore.isValid).toBe(true)
  })
})

describe('writes are refused', () => {
  const ROUTES = [
    '/api/stocky/movements',
    '/api/stocky/movements/x/undo',
    '/api/stocky/seed',
    '/api/stocky/parts/x/recalculate',
    '/api/stocky/discovery/preview',
    '/api/stocky/discovery/apply',
    '/api/stocky/imports/x/undo',
    '/api/stocky/tokens',
    '/api/stocky/tokens/x/revoke',
    '/api/stocky/drift/x/apply',
    '/api/stocky/drift/x/dismiss',
    '/api/stocky/demo-fleet',
  ]

  async function expectRefused(promise) {
    const err = await promise.then(
      () => null,
      (e) => e,
    )
    expect(err, 'the write should be refused').toBeTruthy()
    expect(isDemoReadOnlyError(err)).toBe(true)
    expect(err.message).toBe(DEMO_READ_ONLY_MESSAGE)
    // every view already treats 'aborted' as quiet: no error toast, no inline error
    expect(describeError(err).kind).toBe('aborted')
  }

  it.each(ROUTES)('POST %s', async (path) => {
    await expectRefused(pb.send(path, { method: 'POST', body: {} }))
    expect(onRefuse).toHaveBeenCalledWith(DEMO_READ_ONLY_MESSAGE)
  })

  it.each(['parts', 'locations', 'hosts', 'categories', 'movements', 'units', 'imports'])(
    'create / update / delete on %s',
    async (c) => {
      const before = JSON.stringify(fx)
      await expectRefused(pb.collection(c).create({ label: 'x', name: 'x' }))
      await expectRefused(pb.collection(c).update(fx[c][0]?.id ?? 'x', { label: 'y' }))
      await expectRefused(pb.collection(c).delete(fx[c][0]?.id ?? 'x'))
      expect(JSON.stringify(fx)).toBe(before)
      expect(onRefuse).toHaveBeenCalledTimes(3)
    },
  )

  it('sign-in and password reset inside the demo', async () => {
    await expectRefused(pb.collection('users').authWithPassword('a', 'b'))
    await expectRefused(pb.collection('users').requestPasswordReset('a'))
  })

  it('an unknown GET route is refused too', async () => {
    await expectRefused(pb.send('/api/stocky/anything', { method: 'GET' }))
  })

  it('by default shows ONE info toast with a Sign in action, however often it is hit', async () => {
    const plain = createDemoBackend(fx)
    await plain
      .collection('parts')
      .create({})
      .catch(() => {})
    await plain.send('/api/stocky/movements', { method: 'POST' }).catch(() => {})
    const { toasts } = useToast()
    const mine = toasts.value.filter((t) => t.message === DEMO_READ_ONLY_MESSAGE)
    expect(mine).toHaveLength(1)
    expect(mine[0].kind).toBe('info')
    expect(mine[0].actions.map((a) => a.label)).toEqual(['Sign in'])
    expect(toasts.value.some((t) => t.kind === 'error')).toBe(false)
  })
})

describe('realtime and auth store', () => {
  it('subscribe is a no-op that returns an unsubscribe function and never calls back', async () => {
    vi.useFakeTimers()
    const cb = vi.fn()
    const unsubs = [
      await pb.collection('parts').subscribe('*', cb),
      await pb.collection('users').subscribe(fx.user.id, cb),
      await pb.collection('movements').subscribe('*', cb, { expand: 'units' }),
      await pb.realtime.subscribe('PB_CONNECT', cb),
    ]
    await vi.advanceTimersByTimeAsync(60_000)
    expect(cb).not.toHaveBeenCalled()
    for (const u of unsubs) {
      expect(typeof u).toBe('function')
      await expect(u()).resolves.toBeUndefined()
    }
    await expect(pb.collection('parts').unsubscribe()).resolves.toBeUndefined()
    await expect(pb.realtime.unsubscribe()).resolves.toBeUndefined()
    expect(typeof pb.realtime.clientId).toBe('string')
    vi.useRealTimers()
  })

  it('has its own in-memory auth store that never writes storage', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const removeItem = vi.spyOn(Storage.prototype, 'removeItem')
    expect(pb.authStore.isValid).toBe(true)
    expect(pb.authStore.record.id).toBe(fx.user.id)
    const off = pb.authStore.onChange(() => {})
    expect(typeof off).toBe('function')
    pb.authStore.save('t', { id: 'other' })
    pb.authStore.clear()
    expect(pb.authStore.record.id).toBe(fx.user.id)
    expect(setItem).not.toHaveBeenCalled()
    expect(removeItem).not.toHaveBeenCalled()
  })
})
