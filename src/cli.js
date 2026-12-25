import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { launch } from './chrome.js'
import { compare } from './compare.js'
import { open } from './page.js'
import { safe, safeJson } from './text.js'

// Not 1: that is what Node itself, npx and most shells use when something breaks.
export const FLIPS_FOUND = 20
const CANNOT_TELL = 2

const HELP = `Usage: cascadeflip <development-url> <production-url> [path ...]

Lists CSS declarations that win in development and lose in production
only because the stylesheets come in another order.

  --json             print JSON
  --viewport WxH     window size (default 1280x800)
  --wait MS          how long a page must stay unchanged before it is read (default 500)
  --timeout SECONDS  how long a page may take to settle or answer (default 60)
  --allow-unclear    exit with 0 if the only findings are "cannot tell"
  --chrome PATH      Chrome, Chromium or Edge (also: CHROME_PATH)
  --version, --help

Exit codes: 0 no proven flip, 20 at least one flip, 2 the question could not be answered.
`

const LONGEST = 2 ** 31 - 1 // milliseconds; a timer cannot run longer

const number = (text, name, unit = 1) => {
  if (!/^\d{1,7}$/.test(text) || text === '0') throw new Error(`${name} needs a whole number above 0`)
  if (Number(text) * unit > LONGEST) throw new Error(`${name} can be at most ${Math.floor(LONGEST / unit)}`)
  return Number(text) * unit
}

function base(text) {
  const url = URL.parse(text)
  if (url?.protocol !== 'http:' && url?.protocol !== 'https:') throw new Error(`not an http or https address: ${text}`)
  return url
}

export async function main(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      json: { type: 'boolean' },
      viewport: { type: 'string', default: '1280x800' },
      wait: { type: 'string', default: '500' },
      timeout: { type: 'string', default: '60' },
      'allow-unclear': { type: 'boolean' },
      chrome: { type: 'string' },
      version: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' }
    }
  })
  const say = (text) => new Promise((resolve, reject) => process.stdout.write(text, (error) => error ? reject(error) : resolve()))
  if (values.help) return await say(HELP), 0
  if (values.version) return await say(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version + '\n'), 0

  if (positionals.length < 2) throw new Error('give the development address and the production address; see --help')
  const [dev, production, ...paths] = positionals
  const size = values.viewport.match(/^(\d{1,5})x(\d{1,5})$/)
  if (!size) throw new Error('--viewport needs a size such as 1280x800')
  const settings = {
    width: number(size[1], '--viewport'),
    height: number(size[2], '--viewport'),
    wait: number(values.wait, '--wait'),
    timeout: number(values.timeout, '--timeout', 1000)
  }
  const visits = (paths.length ? paths : ['']).map((path) => [dev, production].map((address) => {
    const from = base(address)
    const url = new URL(path || from.href, from)
    if (url.origin !== from.origin) throw new Error(`not a path: ${path}`)
    return url.href
  }))

  const browser = await launch(settings.timeout, values.chrome)
  const pages = []
  try {
    for (const [a, b] of visits) {
      const left = await open(browser, a, settings)
      const right = await open(browser, b, settings)
      const page = await compare(left, right)
      pages.push({ ...page, redirected: moved(a, page.development) && moved(b, page.production) })
      await left.close()
      await right.close()
    }
  } finally {
    await browser.close()
  }
  const code = pages.some((page) => page.flips.length) ? FLIPS_FOUND
    : pages.some((page) => page.unclear.length) && !values['allow-unclear'] ? CANNOT_TELL : 0
  await say(values.json ? safeJson({ viewport: values.viewport, notChecked: NOT_CHECKED, pages }) + '\n'
    : pages.map(report).join('\n') + (code === FLIPS_FOUND ? '' : `\nNot checked: ${NOT_CHECKED.join(', ')}.\n`))
  return code
}

const NOT_CHECKED = ['pseudo-elements', 'hover and focus', 'shadow DOM', 'iframes', 'navigation inside the app', 'other window sizes', 'image addresses', 'keyframes']

/** Did the page end on another address? A slash at the end and the part after # do not count. */
function moved(asked, reached) {
  const plain = (address) => { const { origin, pathname, search } = new URL(address); return origin + pathname.replace(/\/$/, '') + search }
  return plain(asked) !== plain(reached)
}

function report({ development, production, elements, flips, unclear, other, redirected }) {
  const lines = [development, `-> ${production}`]
  if (redirected) lines.push('  Warning: both addresses led to another one, shown above. Is it the page you meant?')
  for (const { property, reason, development: dev, production: prod, elements: on } of [...flips, ...unclear]) {
    lines.push('',
      `  ${property}: ${dev.value} -> ${prod.value}`,
      ...(reason ? [`    ${reason}`] : []),
      `    on ${on[0]}${on.length > 1 ? ` and ${on.length - 1} more` : ''}`,
      `    development: ${dev.declaration}`,
      `      ${dev.selector}  ${dev.source}`,
      `    production: ${prod.declaration}`,
      `      ${prod.selector}  ${prod.source}`,
      `      served from ${prod.servedFrom}`)
  }
  lines.push('', `  ${flips.length ? count(flips.length, 'order flip') : unclear.length ? 'No proven order flip' : 'No order flip'}. ${elements.paired} of ${Math.max(elements.development, elements.production)} elements compared.`)
  if (unclear.length) lines.push(`  ${count(unclear.length, 'difference')} where the cause is not certain.`,
    '  If you know why, for example a media query that differs on purpose, accept with --allow-unclear.')
  if (other.length) lines.push(`  ${count(other.length, 'element')} still ${other.length > 1 ? 'differ' : 'differs'} for another reason, first: ${other[0].element} (${other[0].properties.slice(0, 3).join(', ')}). --json lists all.`)
  return lines.map(safe).join('\n') + '\n'
}

const count = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`
