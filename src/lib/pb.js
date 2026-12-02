import PocketBase from 'pocketbase'

// Same origin as the app (spec decision #15): in production one container
// serves the app and the API; in dev, Vite proxies /api and /_/ to a local
// PocketBase (vite.config.js). So there's no URL or other config to inject.
const server = new PocketBase('/')

// The stores load several lists at once; don't let the SDK cancel requests it
// considers duplicates.
server.autoCancellation(false)

// A live binding: the stores and api.js read `pb` when they make a call, so
// the no-login demo can put its in-browser backend here (src/demo/boot.js)
// before the app mounts. Outside /demo it is always the server client.
export let pb = server

// Demo only (one page load, never undone): every SDK call goes to `client`
// from now on. The server client and its auth store are left as they are.
export function useDemoBackend(client) {
  if (server.authStore.isValid) {
    throw new Error('Refusing the demo backend while signed in')
  }
  pb = client
}
