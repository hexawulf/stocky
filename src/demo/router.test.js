// The demo router mounts the app's own views under /demo with the SAME route
// names, so every { name: … } link in the views stays inside the demo. Any
// path outside /demo leaves the demo with a full page load.
import { describe, expect, it, vi } from 'vitest'
import { createMemoryHistory } from 'vue-router'
import { createDemoRouter } from './router.js'
import { appChildRoutes } from '@/router/index.js'

function make() {
  const leave = vi.fn()
  const router = createDemoRouter(createMemoryHistory(), { leave })
  return { router, leave }
}

describe('demo router', () => {
  it.each([
    ['/demo', 'home'],
    ['/demo/fleet', 'fleet'],
    ['/demo/stock', 'stock'],
    ['/demo/parts', 'parts'],
    ['/demo/parts/dmprt0000000001', 'part'],
    ['/demo/fleet/dmhst0000000001', 'host-detail'],
    ['/demo/fleet/drift', 'fleet-drift'],
    ['/demo/history', 'history'],
    ['/demo/record', 'record'],
    ['/demo/settings', 'settings'],
    ['/demo/settings/hosts', 'settings-list'],
  ])('deep link %s opens %s without a session', async (path, name) => {
    const { router, leave } = make()
    await router.push(path)
    await router.isReady()
    expect(router.currentRoute.value.name).toBe(name)
    expect(router.currentRoute.value.meta.demo).toBe(true)
    expect(leave).not.toHaveBeenCalled()
  })

  it('has every app view under /demo with its original name', () => {
    const { router } = make()
    for (const route of appChildRoutes()) {
      const params = {}
      if (route.path.includes(':id')) params.id = 'x'
      if (route.path.includes(':kind')) params.kind = 'hosts'
      const r = router.resolve({ name: route.name, params })
      expect(r.path.startsWith('/demo'), `${route.name} -> ${r.path}`).toBe(true)
    }
  })

  it('named links from the views resolve inside the demo', () => {
    const { router } = make()
    expect(router.resolve({ name: 'part', params: { id: 'abc' } }).href).toBe('/demo/parts/abc')
    expect(router.resolve({ name: 'host-detail', params: { id: 'h1' } }).href).toBe(
      '/demo/fleet/h1',
    )
    expect(router.resolve({ name: 'home' }).href).toBe('/demo')
  })

  it('unknown demo paths go to the demo home', async () => {
    const { router } = make()
    await router.push('/demo/does-not-exist')
    await router.isReady()
    expect(router.currentRoute.value.name).toBe('home')
  })

  it.each(['/welcome', '/login', '/parts', '/', '/anything/else'])(
    'navigating to %s leaves the demo (full page load)',
    async (path) => {
      const { router, leave } = make()
      await router.push('/demo')
      await router.isReady()
      await router.push(path)
      expect(leave).toHaveBeenCalledWith(path)
      expect(router.currentRoute.value.name).toBe('home') // the demo page stays until the load
    },
  )

  it('named welcome / login links leave the demo too', async () => {
    const { router, leave } = make()
    await router.push('/demo')
    await router.isReady()
    await router.push({ name: 'login' })
    expect(leave).toHaveBeenCalledWith('/login')
  })
})
