import { createRouter, createWebHistory } from 'vue-router'
import { useAuth } from '@/stores/auth.js'
import { hardNavigate } from '@/lib/demo-mode.js'
import AppShell from '@/layouts/AppShell.vue'
import FleetView from '@/views/FleetView.vue'

// The signed-in views (AppShell's children). The no-login demo mounts the
// same records under /demo (src/demo/router.js), so route names stay the same.
export function appChildRoutes() {
  return [
    { path: '', name: 'home', component: FleetView },
    { path: 'fleet', name: 'fleet', component: FleetView },
    { path: 'stock', name: 'stock', component: () => import('@/views/HomeView.vue') },
    {
      path: 'fleet/drift',
      name: 'fleet-drift',
      component: () => import('@/views/DriftInboxView.vue'),
    },
    {
      path: 'fleet/:id',
      name: 'host-detail',
      component: () => import('@/views/HostDetailView.vue'),
    },
    { path: 'parts', name: 'parts', component: () => import('@/views/PartsView.vue') },
    {
      path: 'parts/new',
      name: 'part-new',
      component: () => import('@/views/PartFormView.vue'),
    },
    {
      path: 'parts/:id/edit',
      name: 'part-edit',
      component: () => import('@/views/PartFormView.vue'),
    },
    {
      path: 'parts/:id',
      name: 'part',
      component: () => import('@/views/PartDetailView.vue'),
    },
    { path: 'record', name: 'record', component: () => import('@/views/RecordView.vue') },
    { path: 'history', name: 'history', component: () => import('@/views/HistoryView.vue') },
    {
      path: 'settings',
      name: 'settings',
      component: () => import('@/views/SettingsView.vue'),
    },
    { path: 'import', name: 'import', component: () => import('@/views/HostImportView.vue') },
    {
      path: 'settings/hosts/:id/import',
      name: 'host-import',
      component: () => import('@/views/HostImportView.vue'),
    },
    {
      path: 'settings/:kind(sites|hosts|categories)',
      name: 'settings-list',
      component: () => import('@/views/ReferenceListView.vue'),
    },
  ]
}

// Every route except Landing (/welcome) and Login (/login) needs a session
// (spec §4.1); the API rules enforce the same thing on the server.
export function createStockyRouter(history = createWebHistory(import.meta.env.BASE_URL)) {
  const router = createRouter({
    history,
    scrollBehavior: () => ({ top: 0 }),
    routes: [
      {
        path: '/welcome',
        name: 'welcome',
        component: () => import('@/views/LandingView.vue'),
        meta: { public: true },
      },
      {
        path: '/login',
        name: 'login',
        component: () => import('@/views/LoginView.vue'),
        meta: { public: true },
      },
      // The no-login demo boots on its own page load (main.js). Public, so a
      // signed-in user is sent to home by the guard below instead.
      {
        path: '/demo/:rest(.*)*',
        name: 'demo-entry',
        component: { render: () => null },
        meta: { public: true },
        beforeEnter: (to) => {
          hardNavigate(to.fullPath)
          return false
        },
      },
      {
        path: '/',
        component: AppShell,
        children: appChildRoutes(),
      },
      { path: '/:pathMatch(.*)*', redirect: '/' },
    ],
  })

  router.beforeEach(async (to) => {
    const { restore, isSignedIn, ensureSeeded } = useAuth()
    await restore() // only does work on the first navigation
    if (to.meta.public) {
      return isSignedIn.value ? { name: 'home', replace: true } : true
    }
    if (!isSignedIn.value) {
      if (to.fullPath === '/') {
        return { name: 'welcome', replace: true }
      }
      return { name: 'login', query: { redirect: to.fullPath } }
    }
    await ensureSeeded() // no-op once seeded (spec §5.4)
    return true
  })

  return router
}
