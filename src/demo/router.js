// Router for the no-login demo: the app's own views (appChildRoutes) under
// /demo with their original names, so every { name: … } link and push in the
// views stays inside the demo without a change. Any path outside /demo
// (Sign in, Welcome, a typed URL) leaves the demo with a full page load.
import { createRouter, createWebHistory } from 'vue-router'
import { appChildRoutes } from '@/router/index.js'
import { leaveDemo as defaultLeave } from '@/lib/demo-mode.js'
import DemoShell from './DemoShell.vue'

const Empty = { render: () => null }

export function createDemoRouter(
  history = createWebHistory(import.meta.env.BASE_URL),
  { leave = defaultLeave } = {},
) {
  const exit = (to) => {
    leave(to.fullPath)
    return false
  }
  return createRouter({
    history,
    scrollBehavior: () => ({ top: 0 }),
    routes: [
      {
        path: '/demo',
        component: DemoShell,
        meta: { demo: true },
        children: [...appChildRoutes(), { path: ':pathMatch(.*)*', redirect: '/demo' }],
      },
      // names the views use for signed-out pages; both leave the demo
      { path: '/welcome', name: 'welcome', component: Empty, beforeEnter: exit },
      { path: '/login', name: 'login', component: Empty, beforeEnter: exit },
      { path: '/:pathMatch(.*)*', component: Empty, beforeEnter: exit },
    ],
  })
}
