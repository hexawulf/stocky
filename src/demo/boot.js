// Boot for the no-login demo (/demo, Stocky 1.4), loaded lazily by main.js
// only when the page was opened on /demo while signed out. It puts the
// in-browser backend behind `pb`, keeps preferences in memory, loads the
// inventory from the fixtures and mounts the app with the demo router.
import { createApp } from 'vue'
import App from '@/App.vue'
import { setDemoMode } from '@/lib/demo-mode.js'
import { useDemoBackend } from '@/lib/pb.js'
import { usePrefsStorage } from '@/lib/prefs.js'
import { useInventory } from '@/stores/inventory.js'
import { createDemoBackend } from './backend.js'
import { buildDemoFixtures } from './fixtures.js'
import { createDemoRouter } from './router.js'
import { createOverlayStorage } from './storage.js'

function localStorageOrNull() {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

// Everything except mounting (also what the isolation test runs).
export async function bootDemoState({ now = new Date() } = {}) {
  const backend = createDemoBackend(buildDemoFixtures(now))
  useDemoBackend(backend) // throws while a real session is valid
  setDemoMode(true)
  usePrefsStorage(createOverlayStorage(localStorageOrNull()))
  const inventory = useInventory()
  await inventory.start()
  return { backend, inventory }
}

export async function bootDemo(selector = '#app') {
  await bootDemoState()
  createApp(App).use(createDemoRouter()).mount(selector)
}
