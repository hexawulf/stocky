import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'

const leaveDemo = vi.hoisted(() => vi.fn())
vi.mock('@/lib/demo-mode.js', async (importOriginal) => ({
  ...(await importOriginal()),
  leaveDemo,
}))

import DemoBanner from './DemoBanner.vue'

afterEach(() => leaveDemo.mockReset())

describe('demo banner', () => {
  it('says what the demo is and offers Sign in and Exit demo', async () => {
    const w = mount(DemoBanner)
    const banner = w.get('[data-test="demo-banner"]')
    expect(banner.attributes('role')).toBe('region')
    expect(banner.attributes('aria-label')).toBe('Demo')
    expect(banner.text()).toContain('Demo with sample data. Read-only, nothing is saved.')
    await w.get('[data-test="demo-signin"]').trigger('click')
    expect(leaveDemo).toHaveBeenLastCalledWith('/login')
    await w.get('[data-test="demo-exit"]').trigger('click')
    expect(leaveDemo).toHaveBeenLastCalledWith('/welcome')
    expect(w.get('[data-test="demo-signin"]').text()).toBe('Sign in')
    expect(w.get('[data-test="demo-exit"]').text()).toBe('Exit demo')
  })
})
