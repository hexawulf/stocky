import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  getFleetName,
  getLastCurrency,
  getStaleHours,
  getTheme,
  setFleetName,
  setLastCurrency,
  setStaleHours,
  setTheme,
  usePrefsStorage,
} from './prefs.js'
import { createOverlayStorage } from '@/demo/storage.js'

afterEach(() => {
  vi.unstubAllGlobals()
  try {
    localStorage.clear()
  } catch {}
})

describe('last used currency (spec §4.7, decision #21)', () => {
  it('round-trips a valid currency', () => {
    expect(getLastCurrency()).toBe('')
    setLastCurrency('USD')
    expect(getLastCurrency()).toBe('USD')
  })

  it('ignores invalid values, stored or given', () => {
    setLastCurrency('JPY')
    expect(getLastCurrency()).toBe('')
    localStorage.setItem('stocky.lastCurrency', 'GBP')
    expect(getLastCurrency()).toBe('')
  })

  it('works when storage throws (private mode, blocked site data)', () => {
    vi.stubGlobal('localStorage', {
      getItem() {
        throw new Error('blocked')
      },
      setItem() {
        throw new Error('blocked')
      },
    })
    expect(() => setLastCurrency('EUR')).not.toThrow()
    expect(getLastCurrency()).toBe('')
  })

  it('round-trips theme, fleetName, and staleHours preferences', () => {
    expect(getTheme()).toBe('system')
    setTheme('light')
    expect(getTheme()).toBe('light')
    setTheme('dark')
    expect(getTheme()).toBe('dark')
    setTheme('bogus')
    expect(getTheme()).toBe('dark')

    expect(getFleetName()).toBe('My Homelab Fleet')
    setFleetName('HexaWulf Fleet')
    expect(getFleetName()).toBe('HexaWulf Fleet')

    expect(getStaleHours()).toBe(48)
    setStaleHours(72)
    expect(getStaleHours()).toBe(72)
  })
})

describe('demo storage overlay (usePrefsStorage)', () => {
  afterEach(() => usePrefsStorage(null))

  it('reads through to localStorage and keeps writes in memory', () => {
    localStorage.setItem('stocky.theme', 'dark')
    localStorage.setItem('stocky.fleetName', 'Mine')
    const overlay = createOverlayStorage(localStorage)
    usePrefsStorage(overlay)
    expect(getTheme()).toBe('dark')
    expect(getFleetName()).toBe('Mine')
    setTheme('light')
    setFleetName('Demo')
    setStaleHours(12)
    setLastCurrency('EUR')
    expect(getTheme()).toBe('light')
    expect(getFleetName()).toBe('Demo')
    expect(getStaleHours()).toBe(12)
    expect(getLastCurrency()).toBe('EUR')
    expect(localStorage.getItem('stocky.theme')).toBe('dark')
    expect(localStorage.getItem('stocky.fleetName')).toBe('Mine')
    expect(localStorage.getItem('stocky.staleHours')).toBeNull()
    expect(localStorage.getItem('stocky.lastCurrency')).toBeNull()
    usePrefsStorage(null)
    expect(getTheme()).toBe('dark')
  })
})
