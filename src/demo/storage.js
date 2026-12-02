// A Storage-like overlay for the demo's preferences (theme, fleet name, …):
// reads fall through to the real storage, writes stay in memory, so no
// existing localStorage key is ever changed by the demo.
export function createOverlayStorage(base) {
  const mine = new Map()
  const read = (key) => {
    try {
      return base?.getItem(key) ?? null
    } catch {
      return null
    }
  }
  return {
    getItem: (key) => (mine.has(key) ? mine.get(key) : read(key)),
    setItem: (key, value) => void mine.set(key, String(value)),
    removeItem: (key) => void mine.set(key, null),
  }
}
