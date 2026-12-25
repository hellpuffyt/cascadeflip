import { SourceMap } from 'node:module'
import { isAbsolute, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

// Everything in this function runs inside the page, in a world of its own that page scripts cannot change.
function install() {
  const skipped = new Set(['HEAD', 'SCRIPT', 'STYLE', 'LINK', 'META', 'TEMPLATE', 'NOSCRIPT',
    'NEXTJS-PORTAL', 'NEXT-ROUTE-ANNOUNCER', 'VITE-ERROR-OVERLAY'])
  const elements = []
  const paths = []
  ;(function walk(element, path) {
    elements.push(element)
    paths.push(path)
    const children = [...element.children].filter((child) => !skipped.has(child.tagName))
    const total = {}
    const seen = {}
    for (const { localName } of children) total[localName] = (total[localName] ?? 0) + 1
    for (const child of children) {
      const name = child.localName
      seen[name] = (seen[name] ?? 0) + 1
      walk(child, child === document.body ? 'body' : `${path} > ${CSS.escape(name)}${total[name] > 1 ? `:nth-of-type(${seen[name]})` : ''}`)
    }
  })(document.documentElement, 'html')
  const properties = [...getComputedStyle(document.body)].filter((name) => !name.startsWith('--'))

  const still = () => {
    for (const animation of document.getAnimations()) {
      try { animation.finish() } catch { animation.cancel() } // an endless one cannot finish
    }
  }
  const tokens = (element) => [
    ...[...element.classList].map((name) => `.${name}`),
    ...(element.id ? [`#${element.id}`] : []),
    ...[...element.attributes].filter((a) => a.value === '' && a.name !== 'class' && a.name !== 'id').map((a) => `[${a.name}]`)
  ]

  // Custom properties are inherited by everything below, so only a value that is new on an element is listed.
  const variables = () => {
    const all = new Map()
    return elements.map((element) => {
      const own = Object.fromEntries([...element.computedStyleMap()].filter(([name]) => name.startsWith('--')).map(([name, value]) => [name, value.join('').trim()]))
      all.set(element, own)
      const above = all.get(element.parentElement) ?? {}
      return Object.fromEntries(Object.entries(own).filter(([name, value]) => above[name] !== value))
    })
  }

  globalThis.cascadeflip = {
    elements,
    snapshot() {
      still()
      const ids = new Map()
      const values = elements.map((element) => {
        const style = getComputedStyle(element)
        return properties.map((property) => {
          const value = style.getPropertyValue(property)
          if (!ids.has(value)) ids.set(value, ids.size)
          return ids.get(value)
        })
      })
      return { url: location.href, properties, strings: [...ids.keys()], values, paths, tokens: elements.map(tokens), variables: variables() }
    },
    /** Lets the given declarations win on one element. Returns the computed values that result. */
    force(index, declarations, wanted) {
      const { style } = elements[index]
      for (const { name, value } of declarations) style.setProperty(name, value, 'important')
      still()
      const computed = getComputedStyle(elements[index])
      return wanted.map((property) => computed.getPropertyValue(property))
    },
    /** Minifiers write one selector in many ways. The browser writes each of them in only one. */
    spell(selector) {
      const sheet = new CSSStyleSheet()
      sheet.replaceSync(`${selector} {}`)
      return sheet.cssRules[0]?.selectorText ?? selector
    },
    longhands(name) {
      const { style } = document.createElement('i')
      style.setProperty(name, 'inherit')
      return [...style]
    },
    style: (index) => elements[index].getAttribute('style'),
    restore(index, before) {
      if (before === null) elements[index].removeAttribute('style')
      else elements[index].setAttribute('style', before)
      still()
    }
  }
}

const PROGRESS = `[document.readyState, document.getElementsByTagName('*').length, document.fonts.status,
  [...document.styleSheets, ...document.adoptedStyleSheets].reduce((n, s) => { try { return n + 1 + s.cssRules.length } catch { return n + 1 } }, 0)].join()`

const BLOCKING = new Set(['Document', 'Script', 'Stylesheet', 'Font'])
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export async function open(browser, url, { width, height, wait, timeout }) {
  const { browserContextId } = await browser.send('Target.createBrowserContext')
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank', browserContextId })
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true })
  let deadline = Date.now() + timeout
  const send = (method, params) => browser.send(method, params, sessionId, Math.min(timeout, Math.max(1, deadline - Date.now())))
    .catch((error) => { throw new Error(`${url}: ${error.message}`) })

  const sheets = new Map()
  const loading = new Map()
  let status
  let frame
  const listener = ({ sessionId: from, method, params }) => {
    if (from !== sessionId) return
    if (method === 'CSS.styleSheetAdded') sheets.set(params.header.styleSheetId, params.header)
    else if (method === 'Network.requestWillBeSent' && BLOCKING.has(params.type)) loading.set(params.requestId, params.request.url)
    else if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') loading.delete(params.requestId)
    else if (method === 'Network.responseReceived' && params.type === 'Document' && params.frameId === frame) status = params.response.status
    else if (method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: false }).catch(() => {})
  }
  browser.listeners.add(listener)

  for (const domain of ['Page', 'Network', 'DOM', 'CSS']) await send(`${domain}.enable`)
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  frame = (await send('Page.getFrameTree')).frameTree.frame.id

  const { errorText } = await send('Page.navigate', { url })
  if (errorText) throw new Error(`could not open ${url}: ${errorText}`)

  // A development server adds styles by script and may reload once, so wait until nothing changes any more.
  let last
  let since = Date.now()
  while (true) {
    const { result } = await send('Runtime.evaluate', { expression: PROGRESS, returnByValue: true }).catch(() => ({ result: {} }))
    const now = Date.now()
    if (result.value !== last || !result.value?.startsWith('complete') || loading.size) {
      last = result.value
      since = now
    } else if (now - since >= wait) break
    if (now > deadline) throw new Error(`${url} did not settle in ${timeout / 1000} s ${[...loading.values()].slice(0, 3).join(' ')}`)
    await sleep(50)
  }
  deadline = Infinity // from here on every single call has the full time
  if (status >= 400) throw new Error(`${url} answered with HTTP ${status}`)

  const { executionContextId: contextId } = await send('Page.createIsolatedWorld', { frameId: frame, worldName: 'cascadeflip' })
  async function run(expression, returnByValue = true) {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, contextId, returnByValue })
    if (exceptionDetails) throw new Error(`${url}: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`)
    return returnByValue ? result.value : result.objectId
  }
  await run(`(${install})()`)
  await send('DOM.getDocument', { depth: 0 })

  const call = (name, ...args) => run(`cascadeflip.${name}(${args.map((a) => JSON.stringify(a)).join()})`)
  const known = new Map()
  const remember = async (what, text) => {
    const key = `${what} ${text}`
    if (!known.has(key)) known.set(key, await call(what, text))
    return known.get(key)
  }
  return {
    longhands: (name) => remember('longhands', name),
    spell: (selector) => remember('spell', selector),
    /** The text of every stylesheet, also of those from other servers. */
    async css() {
      const texts = await Promise.all([...sheets.keys()].map((styleSheetId) =>
        send('CSS.getStyleSheetText', { styleSheetId }).then((r) => r.text, () => ''))) // a sheet can be gone by now
      return texts.join('\n')
    },
    snapshot: () => call('snapshot'),
    force: (...args) => call('force', ...args),
    style: (index) => call('style', index),
    restore: (...args) => call('restore', ...args),
    async matched(index) {
      const objectId = await run(`cascadeflip.elements[${index}]`, false)
      const { nodeId } = await send('DOM.requestNode', { objectId })
      return send('CSS.getMatchedStylesForNode', { nodeId })
    },
    locate: locator(sheets, send, url),
    async close() {
      browser.listeners.delete(listener)
      await browser.send('Target.disposeBrowserContext', { browserContextId })
    }
  }
}

/** Turns a position in a stylesheet into the name of the file it came from, as well as the page can tell. */
function locator(sheets, send, pageUrl) {
  const cache = new Map()
  const once = (key, make) => cache.has(key) ? cache.get(key) : cache.set(key, make()).get(key)

  async function sourceMap({ sourceURL, sourceMapURL }) {
    if (!sourceMapURL) return
    try {
      const at = new URL(sourceMapURL, sourceURL || pageUrl)
      // The page chose this address: read it only from the page's own server.
      if (at.protocol !== 'data:' && at.origin !== new URL(pageUrl).origin) return
      const answer = await fetch(at, { redirect: 'error', signal: AbortSignal.timeout(10_000) })
      return answer.ok ? new SourceMap(await answer.json()) : undefined
    } catch { /* a broken map only costs the better name */ }
  }
  async function viteId({ ownerNode }) {
    if (!ownerNode) return
    const { node } = await send('DOM.describeNode', { backendNodeId: ownerNode })
    const at = node.attributes?.indexOf('data-vite-dev-id') ?? -1
    return at < 0 ? undefined : node.attributes[at + 1]
  }

  return async function locate({ sheet: id, line, column }) {
    const header = sheets.get(id)
    if (!header) return '(unknown stylesheet)'
    const entry = (await once(`map ${id}`, () => sourceMap(header)))?.findEntry(line, column)
    if (entry?.originalSource) return `${tidy(entry.originalSource)}:${entry.originalLine + 1}`
    const vite = await once(`vite ${id}`, () => viteId(header))
    if (vite) return tidy(vite)
    const { text } = await once(`text ${id}`, () => send('CSS.getStyleSheetText', { styleSheetId: id }))
    const before = text.split('\n').slice(0, line + 1).join('\n')
    const banner = [...before.matchAll(/^ {2}!\*\*\* css (?:.*!)?(\S+) \*\*\*!$/gm)].at(-1) // webpack in development
    if (banner) return tidy(banner[1])
    if (header.isInline || !header.sourceURL) return `<style>:${line + 1}`
    const { origin, pathname } = new URL(header.sourceURL, pageUrl)
    return `${origin === new URL(pageUrl).origin ? '' : origin}${pathname}:${line + 1}:${column + 1}`
  }
}

/** Shortens a path inside the current folder. */
function tidy(name) {
  let path = name.replace(/\?.*$/s, '')
  try { if (path.startsWith('file:')) path = fileURLToPath(path) } catch { return path }
  if (!isAbsolute(path)) return path.replace(/^\.\//, '')
  const short = relative(process.cwd(), path)
  return short.startsWith('..') ? path : short
}
