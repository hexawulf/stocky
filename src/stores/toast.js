// Short-lived messages with optional actions, e.g. "Recorded · Undo · View
// part" (spec §4.7). ToastHost.vue (in App.vue) renders them.
import { ref } from 'vue'

const toasts = ref([])
let nextId = 1

// actions: [{ label, to?: route location, run?: async () => void }]
// An empty message shows nothing (-> 0). dedupe: if the same message is
// already on screen, keep that one instead of stacking a copy.
export function showToast(
  message,
  { actions = [], timeout = 6000, kind = 'info', dedupe = false } = {},
) {
  if (!message) return 0
  if (dedupe) {
    const shown = toasts.value.find((t) => t.message === message)
    if (shown) return shown.id
  }
  const id = nextId++
  toasts.value.push({ id, message, actions, kind })
  if (timeout) setTimeout(() => dismissToast(id), timeout)
  return id
}

export function dismissToast(id) {
  toasts.value = toasts.value.filter((t) => t.id !== id)
}

export function useToast() {
  return { toasts, showToast, dismissToast }
}
