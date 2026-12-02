// Synthetic demo data (/demo): big enough to make every page look real,
// internally consistent, and free of anything that could be real.
import { describe, expect, it } from 'vitest'
import { buildDemoFixtures, DEMO_SAMPLE } from './fixtures.js'

const NOW = new Date('2026-12-02T10:00:00Z')
const DAY = 24 * 60 * 60 * 1000
const fx = buildDemoFixtures(NOW)

describe('size and shape', () => {
  it('has 4-6 hosts, 25-40 parts and 40-80 movements over about 90 days', () => {
    expect(fx.hosts.length).toBeGreaterThanOrEqual(4)
    expect(fx.hosts.length).toBeLessThanOrEqual(6)
    expect(fx.parts.length).toBeGreaterThanOrEqual(25)
    expect(fx.parts.length).toBeLessThanOrEqual(40)
    expect(fx.movements.length).toBeGreaterThanOrEqual(40)
    expect(fx.movements.length).toBeLessThanOrEqual(80)
    const dates = fx.movements.map((m) => m.date).sort()
    const span = (Date.parse(dates.at(-1)) - Date.parse(dates[0])) / DAY
    expect(span).toBeGreaterThanOrEqual(60)
    expect(span).toBeLessThanOrEqual(95)
    expect(dates.at(-1) <= NOW.toISOString().slice(0, 10)).toBe(true)
  })

  it('uses PocketBase-shaped 15-character ids, unique across the data set', () => {
    const all = [
      fx.user,
      ...fx.locations,
      ...fx.hosts,
      ...fx.categories,
      ...fx.parts,
      ...fx.movements,
      ...fx.units,
      ...fx.imports,
      ...fx.pending_snapshots,
    ]
    for (const r of all) expect(r.id).toMatch(/^[a-z0-9]{15}$/)
    expect(new Set(all.map((r) => r.id)).size).toBe(all.length)
  })

  it('has clearly fake host names, one transit location and a few sites', () => {
    for (const h of fx.hosts) expect(h.label).toMatch(/^demo-node-\d{2}$/)
    expect(fx.locations.filter((l) => l.kind === 'transit')).toHaveLength(1)
    expect(fx.locations.filter((l) => l.kind === 'site').length).toBeGreaterThanOrEqual(2)
    for (const u of fx.units) expect(u.serial).toMatch(/^DEMO-/)
  })

  it('exposes a sample part and host for deep links', () => {
    expect(fx.parts.some((p) => p.id === DEMO_SAMPLE.partId)).toBe(true)
    expect(fx.hosts.some((h) => h.id === DEMO_SAMPLE.hostId)).toBe(true)
  })

  it('is deterministic for a given "now"', () => {
    expect(buildDemoFixtures(NOW)).toEqual(fx)
  })

  it('makes Fleet look live: most hosts seen in the last hour, one stale, one with drift', () => {
    const ages = fx.hosts.map((h) => (NOW - Date.parse(h.lastSeenAt)) / 3600000)
    expect(ages.filter((a) => a <= 1).length).toBeGreaterThanOrEqual(fx.hosts.length - 2)
    expect(ages.some((a) => a > 72)).toBe(true)
    const drifted = fx.hosts.filter((h) => h.driftCount > 0)
    expect(drifted).toHaveLength(1)
    expect(fx.pending_snapshots.some((s) => s.host === drifted[0].id)).toBe(true)
  })
})

describe('referential integrity and stock arithmetic', () => {
  const ids = (list) => new Set(list.map((r) => r.id))
  const locs = ids(fx.locations)
  const hosts = ids(fx.hosts)
  const cats = ids(fx.categories)
  const parts = ids(fx.parts)
  const units = ids(fx.units)
  const imports = ids(fx.imports)
  const moves = ids(fx.movements)

  it('every relation points at an existing record of the right collection', () => {
    for (const h of fx.hosts) expect(locs.has(h.site)).toBe(true)
    for (const p of fx.parts) expect(cats.has(p.category)).toBe(true)
    for (const m of fx.movements) {
      expect(parts.has(m.part)).toBe(true)
      for (const k of ['fromLocation', 'toLocation']) if (m[k]) expect(locs.has(m[k])).toBe(true)
      for (const k of ['fromHost', 'toHost']) if (m[k]) expect(hosts.has(m[k])).toBe(true)
      if (m.reverses) expect(moves.has(m.reverses)).toBe(true)
      if (m.import) expect(imports.has(m.import)).toBe(true)
      for (const u of m.units) expect(units.has(u)).toBe(true)
    }
    for (const u of fx.units) {
      expect(parts.has(u.part)).toBe(true)
      if (u.host) expect(hosts.has(u.host)).toBe(true)
    }
    for (const i of fx.imports) {
      expect(hosts.has(i.host)).toBe(true)
      for (const m of i.movements) expect(moves.has(m)).toBe(true)
    }
  })

  it('part totals are exactly what the movements add up to, and never go negative', () => {
    const spare = {}
    const installed = {}
    const add = (map, part, place, q) => {
      map[part] ??= {}
      map[part][place] = (map[part][place] ?? 0) + q
      expect(map[part][place], `negative stock for ${part} at ${place}`).toBeGreaterThanOrEqual(0)
    }
    const ordered = [...fx.movements].sort((a, b) =>
      a.date === b.date ? (a.created < b.created ? -1 : 1) : a.date < b.date ? -1 : 1,
    )
    for (const m of ordered) {
      const q = m.quantity
      if (m.toLocation) add(spare, m.part, m.toLocation, q)
      if (m.toHost) add(installed, m.part, m.toHost, q)
      if (m.fromLocation) add(spare, m.part, m.fromLocation, -q)
      if (m.fromHost) add(installed, m.part, m.fromHost, -q)
    }
    const nonZero = (o = {}) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== 0))
    for (const p of fx.parts) {
      expect(nonZero(p.spare), `${p.name} spare`).toEqual(nonZero(spare[p.id]))
      expect(nonZero(p.installed), `${p.name} installed`).toEqual(nonZero(installed[p.id]))
      expect(p.spareTotal).toBe(Object.values(p.spare).reduce((a, b) => a + b, 0))
    }
  })

  it('has an undone movement and its reversal, a discovery import and low-stock parts', () => {
    const rev = fx.movements.find((m) => m.reverses)
    expect(rev).toBeTruthy()
    expect(fx.movements.filter((m) => m.import).length).toBeGreaterThanOrEqual(2)
    expect(fx.parts.some((p) => p.lowStockEnabled && p.spareTotal <= p.lowStockThreshold)).toBe(
      true,
    )
    expect(fx.user.lastMovementId).toBe('') // no Undo buttons in a read-only demo
  })
})

describe('privacy: nothing real', () => {
  const text = JSON.stringify(fx)

  it('no IPv4/IPv6 addresses, MAC addresses, e-mail addresses or home paths', () => {
    expect(text).not.toMatch(/\b\d{1,3}(\.\d{1,3}){3}\b/)
    expect(text).not.toMatch(/\b[0-9a-f]{2}([:-][0-9a-f]{2}){5}\b/i)
    expect(text).not.toMatch(/\b[0-9a-f]{1,4}(:[0-9a-f]{0,4}){4,7}\b/i)
    expect(text).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/)
    expect(text).not.toMatch(/\/home\/|\/Users\/|C:\\\\/i)
  })

  it('every host name anywhere in the data is a demo-node-NN name', () => {
    // structural, so the public repo needs no list of real names to check against
    const names = [
      ...fx.hosts.map((h) => h.label),
      ...fx.hosts.map((h) => h.specs.hostname),
      ...fx.hosts.map((h) => h.machineIdHash.replace(/^demo:/, '')),
      ...fx.imports.map((i) => i.hostname),
      ...fx.imports.map((i) => i.machineIdHash.replace(/^demo:/, '')),
      ...fx.pending_snapshots.map((s) => s.snapshot.host.hostname),
    ]
    for (const n of names) expect(n).toMatch(/^demo-node-\d{2}$/)
    expect(fx.user.email).toBe('')
    expect(text).not.toMatch(/https?:\/\//)
    expect(text).not.toMatch(/\.(dev|com|net|org|de|tw|io|local|lan)\b/i)
  })

  it('serial-like fields are all DEMO- values', () => {
    const serials = []
    for (const h of fx.hosts) {
      const s = h.specs
      for (const d of s.storage?.drives ?? []) serials.push(d.serial)
      for (const m of s.memory?.modules ?? []) serials.push(m.serial)
      for (const g of s.gpus ?? []) serials.push(g.serial)
      for (const n of s.nics ?? []) serials.push(n.serial)
      for (const x of s.hats ?? []) serials.push(x.serial)
    }
    for (const sn of fx.pending_snapshots.flatMap((p) => p.snapshot.items.map((i) => i.serial)))
      serials.push(sn)
    expect(serials.length).toBeGreaterThan(10)
    for (const sn of serials.filter(Boolean)) expect(sn).toMatch(/^DEMO-/)
    for (const h of fx.hosts) expect(h.machineIdHash).toMatch(/^demo:/)
  })
})
