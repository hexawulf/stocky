import './assets/main.css'

import { createApp } from 'vue'
import App from './App.vue'
import { createStockyRouter } from './router'
import { initTheme } from './composables/useTheme.js'
import { isDemoPath } from './lib/demo-mode.js'
import { pb } from './lib/pb.js'

initTheme()

// The no-login demo (/demo) boots from its own lazy chunk with an in-browser
// backend and its own router. A signed-in user who opens it gets the real app.
const onDemoPath = isDemoPath(window.location.pathname)
if (onDemoPath && !pb.authStore.isValid) {
  import('./demo/boot.js').then(({ bootDemo }) => bootDemo('#app'))
} else {
  if (onDemoPath) window.history.replaceState(null, '', '/')
  createApp(App).use(createStockyRouter()).mount('#app')
}
