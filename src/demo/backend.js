// In-browser backend for the no-login demo (/demo, Stocky 1.4).
//
// It answers exactly the PocketBase SDK calls the signed-in UI makes (see
// PLAN A-1: collection().getFullList/getList/create/update/delete/subscribe/
// unsubscribe/authRefresh/authWithPassword/requestPasswordReset, filter,
// send, realtime, authStore) from synthetic fixtures. It never sends a
// request, never writes storage and never calls back from a subscription,
// so the inventory store's `pb.authStore.save` path cannot run. Every write
// is refused with one info toast.
import PocketBase from 'pocketbase'
import { DEMO_READ_ONLY_MESSAGE, leaveDemo } from '@/lib/demo-mode.js'
import { showToast } from '@/stores/toast.js'

const COLLECTIONS = [
  'locations',
  'hosts',
  'categories',
  'parts',
  'movements',
  'units',
  'imports',
  'pending_snapshots',
  'ingest_tokens',
]

const clone = (v) => structuredClone(v)

export function isDemoReadOnlyError(err) {
  return err?.isDemoReadOnly === true
}

// Shaped like the SDK's ClientResponseError for a request that never left
// the browser: describeError() reads isAbort and keeps the view quiet.
function readOnlyError(url) {
  return Object.assign(new Error(DEMO_READ_ONLY_MESSAGE), {
    name: 'DemoReadOnlyError',
    isDemoReadOnly: true,
    isAbort: true,
    status: 0,
    url,
    response: {},
    data: {},
  })
}

function showReadOnlyToast(message) {
  showToast(message, {
    kind: 'info',
    dedupe: true,
    actions: [{ label: 'Sign in', run: () => leaveDemo('/login') }],
  })
}

// --- the filter subset the app uses ---------------------------------------------------
// operands: field, field:length, "string", 'string', number, true, false, null
// operators: = != > >= < <=, &&, ||, parentheses. Anything else throws, so a
// new filter in the app fails the demo tests instead of silently matching.

function tokenize(src) {
  const tokens = []
  let i = 0
  const fail = () => {
    throw new Error(`Unsupported demo filter near "${src.slice(i, i + 12)}" in: ${src}`)
  }
  while (i < src.length) {
    const c = src[i]
    if (/\s/.test(c)) {
      i++
    } else if (c === '(' || c === ')') {
      tokens.push({ t: c })
      i++
    } else if (src.startsWith('&&', i) || src.startsWith('||', i)) {
      tokens.push({ t: src.slice(i, i + 2) })
      i += 2
    } else if (/^(!=|>=|<=)/.test(src.slice(i, i + 2))) {
      tokens.push({ t: 'op', v: src.slice(i, i + 2) })
      i += 2
    } else if (c === '=' || c === '>' || c === '<') {
      tokens.push({ t: 'op', v: c })
      i++
    } else if (c === '"') {
      let j = i + 1
      while (j < src.length && src[j] !== '"') j += src[j] === '\\' ? 2 : 1
      if (j >= src.length) fail()
      tokens.push({ t: 'val', v: JSON.parse(src.slice(i, j + 1)) })
      i = j + 1
    } else if (c === "'") {
      const j = src.indexOf("'", i + 1)
      if (j < 0) fail()
      tokens.push({ t: 'val', v: src.slice(i + 1, j) })
      i = j + 1
    } else if (/[-\d]/.test(c)) {
      const m = /^-?\d+(\.\d+)?/.exec(src.slice(i))
      if (!m) fail()
      tokens.push({ t: 'val', v: Number(m[0]) })
      i += m[0].length
    } else {
      const m = /^[A-Za-z_][A-Za-z0-9_.]*(:length)?/.exec(src.slice(i))
      if (!m) fail()
      const word = m[0]
      if (word === 'true' || word === 'false') tokens.push({ t: 'val', v: word === 'true' })
      else if (word === 'null') tokens.push({ t: 'val', v: null })
      else tokens.push({ t: 'field', v: word })
      i += word.length
    }
  }
  return tokens
}

function compileFilter(src) {
  const tokens = tokenize(src)
  let pos = 0
  const peek = () => tokens[pos]
  const fail = () => {
    throw new Error(`Unsupported demo filter: ${src}`)
  }
  function operand() {
    const tok = tokens[pos++]
    if (!tok) fail()
    if (tok.t === 'val') return () => tok.v
    if (tok.t !== 'field') fail()
    const [path, mod] = tok.v.split(':')
    return (r) => {
      const v = path.split('.').reduce((o, k) => o?.[k], r)
      if (mod === 'length') return Array.isArray(v) ? v.length : 0
      return v
    }
  }
  function comparison() {
    if (peek()?.t === '(') {
      pos++
      const inner = or()
      if (peek()?.t !== ')') fail()
      pos++
      return inner
    }
    const left = operand()
    const op = tokens[pos++]
    if (op?.t !== 'op') fail()
    const right = operand()
    const eq = (a, b) => (Array.isArray(a) ? a.includes(b) : (a ?? '') === (b ?? ''))
    switch (op.v) {
      case '=':
        return (r) => eq(left(r), right(r))
      case '!=':
        return (r) => !eq(left(r), right(r))
      case '>':
        return (r) => left(r) > right(r)
      case '>=':
        return (r) => left(r) >= right(r)
      case '<':
        return (r) => left(r) < right(r)
      default:
        return (r) => left(r) <= right(r)
    }
  }
  function and() {
    let node = comparison()
    while (peek()?.t === '&&') {
      pos++
      const a = node
      const b = comparison()
      node = (r) => a(r) && b(r)
    }
    return node
  }
  function or() {
    let node = and()
    while (peek()?.t === '||') {
      pos++
      const a = node
      const b = and()
      node = (r) => a(r) || b(r)
    }
    return node
  }
  const fn = or()
  if (pos !== tokens.length) fail()
  return fn
}

function sorter(sort) {
  const keys = String(sort || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => (s.startsWith('-') ? { k: s.slice(1), dir: -1 } : { k: s, dir: 1 }))
  return (a, b) => {
    for (const { k, dir } of keys) {
      const x = a[k] ?? ''
      const y = b[k] ?? ''
      if (x < y) return -dir
      if (x > y) return dir
    }
    return 0
  }
}

// -> a client with the PocketBase SDK surface the app uses, over `fixtures`
export function createDemoBackend(fixtures, { onRefuse = showReadOnlyToast } = {}) {
  const data = Object.fromEntries(COLLECTIONS.map((c) => [c, fixtures[c] ?? []]))
  const user = fixtures.user
  const byId = new Map()
  for (const c of COLLECTIONS) for (const r of data[c]) byId.set(r.id, r)

  function refuse(url) {
    onRefuse(DEMO_READ_ONLY_MESSAGE)
    return Promise.reject(readOnlyError(url))
  }

  function query(name, { filter = '', sort = '', expand = '' } = {}) {
    if (!(name in data)) throw new Error(`demo backend: unknown collection ${name}`)
    const match = filter ? compileFilter(filter) : () => true
    const list = data[name].filter((r) => match(r)).map(clone)
    if (sort) list.sort(sorter(sort))
    const fields = String(expand || '')
      .split(',')
      .map((f) => f.trim())
      .filter(Boolean)
    if (fields.length) {
      for (const r of list) {
        r.expand = {}
        for (const f of fields) {
          const v = r[f]
          if (Array.isArray(v))
            r.expand[f] = v
              .map((x) => byId.get(x))
              .filter(Boolean)
              .map(clone)
          else if (v && byId.has(v)) r.expand[f] = clone(byId.get(v))
        }
      }
    }
    return list
  }

  const noop = async () => {}
  const authStore = {
    token: 'demo-session',
    record: clone(user),
    get model() {
      return this.record
    },
    get isValid() {
      return true
    },
    get isSuperuser() {
      return false
    },
    // the demo session never changes and never reaches storage
    save() {},
    clear() {},
    onChange() {
      return () => {}
    },
  }

  function collection(name) {
    const url = `/api/collections/${name}/records`
    const api = {
      getFullList(options = {}) {
        if (name === 'users') return Promise.resolve([clone(user)])
        try {
          return Promise.resolve(query(name, options))
        } catch (err) {
          return Promise.reject(err)
        }
      },
      getList(page = 1, perPage = 30, options = {}) {
        try {
          const all = query(name, options)
          const totalPages = Math.max(1, Math.ceil(all.length / perPage))
          const items = all.slice((page - 1) * perPage, page * perPage)
          return Promise.resolve({ page, perPage, totalItems: all.length, totalPages, items })
        } catch (err) {
          return Promise.reject(err)
        }
      },
      create: () => refuse(url),
      update: () => refuse(url),
      delete: () => refuse(url),
      subscribe: async () => noop,
      unsubscribe: noop,
    }
    if (name === 'users') {
      api.authRefresh = () => Promise.resolve({ token: authStore.token, record: clone(user) })
      api.authWithPassword = () => refuse(`/api/collections/${name}/auth-with-password`)
      api.requestPasswordReset = () => refuse(`/api/collections/${name}/request-password-reset`)
    }
    return api
  }

  return {
    isDemo: true,
    authStore,
    collection,
    // the SDK's own pure helper, so filters are built exactly as in production
    filter: (raw, params) => PocketBase.prototype.filter.call(null, raw, params),
    autoCancellation() {},
    send(path, options = {}) {
      const method = String(options.method || 'GET').toUpperCase()
      if (method === 'GET' && path === '/api/stocky/about') {
        return Promise.resolve({
          pocketbase: 'in-browser demo',
          schema: 'demo',
          migration: 'demo data',
        })
      }
      return refuse(path)
    },
    realtime: {
      clientId: 'demo-realtime',
      isConnected: false,
      subscribe: async () => noop,
      unsubscribe: noop,
      unsubscribeByPrefix: noop,
    },
  }
}
