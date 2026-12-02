import { afterEach, describe, expect, it } from 'vitest'
import { showToast, useToast } from './toast.js'

afterEach(() => {
  useToast().toasts.value = []
})

describe('toasts', () => {
  it('ignores an empty message (nothing useful to show)', () => {
    expect(showToast('')).toBe(0)
    expect(showToast(undefined)).toBe(0)
    expect(useToast().toasts.value).toEqual([])
  })

  it('stacks identical messages by default', () => {
    showToast('Recorded')
    showToast('Recorded')
    expect(useToast().toasts.value).toHaveLength(2)
  })

  it('keeps one copy of a message shown with dedupe', () => {
    const a = showToast('Read-only', { dedupe: true, timeout: 0 })
    const b = showToast('Read-only', { dedupe: true, timeout: 0 })
    expect(b).toBe(a)
    expect(useToast().toasts.value).toHaveLength(1)
  })
})
