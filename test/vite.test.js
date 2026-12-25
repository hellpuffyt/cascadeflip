import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build, createServer, preview } from 'vite'
import { run } from './helpers.js'

/** Builds an app, starts both servers and compares the paths. */
async function compare(fill, paths) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'cascadeflip-vite-')))
  const servers = []
  try {
    fill(root)
    const options = { root, configFile: false, logLevel: 'error', server: { host: '127.0.0.1', port: 0 }, preview: { host: '127.0.0.1', port: 0 } }
    await build(options)
    servers.push(await (await createServer(options)).listen(), await preview(options))
    const addresses = servers.map((s) => `http://127.0.0.1:${s.httpServer.address().port}`)
    const { code, stdout, stderr } = await run([...addresses, ...paths, '--json'], { cwd: root })
    assert.equal(code, 20, stderr + stdout)
    return JSON.parse(stdout).pages
  } finally {
    await Promise.all(servers.map((s) => s.close()))
    rmSync(root, { recursive: true, force: true })
  }
}
const example = fileURLToPath(new URL('../examples/vite', import.meta.url))

test('a real Vite app: blue in development, red in production', async () => {
  const [one, two] = await compare((root) => cpSync(example, root, { recursive: true }), ['/one', '/two'])
  assert.deepEqual([one.flips, one.unclear, one.other, two.unclear, two.other], [[], [], [], [], []])
  assert.equal(two.flips.length, 1)
  const [{ property, development, production }] = two.flips
  assert.deepEqual([property, development.value, development.source, production.value, production.source],
    ['background-color', 'rgb(0, 0, 255)', 'src/button.module.css', 'rgb(255, 0, 0)', 'src/two.module.css'])
  assert.match(production.servedFrom, /^\/assets\/two-.*\.css:1:\d+$/)
})

// What a page may write (S is its section), and an element it matches. The real minifier decides what becomes of it.
const SELECTORS = [
  ['S .a[data-state="open"]', '<p class="a" data-state="open">'],
  ['S .a[title=\'two words\']', '<p class="a" title="two words">'],
  ['S .a:nth-child(2n+1)', '<p class="a">'],
  ['S *.a.c', '<p class="a c">'],
  ['S .a:is(.c)', '<p class="a c">'],
  ['S .a:not(.z)', '<p class="a">'],
  ['S .a:not([href])', '<p class="a">'],
  ['S .a.\\31 0\\%', '<p class="a 10%">'],
  ['S.up { & .a', '<p class="a">'],
  ['S.up   >   .a', '<p class="a">']
]
test('selectors that the minifier of Vite rewrites', async () => {
  const [page] = await compare((root) => {
    mkdirSync(join(root, 'src'))
    const files = {
      'index.html': '<!doctype html><title>t</title><div id="app"></div><script type="module" src="/src/main.js"></script>',
      'src/main.js': "(location.pathname === '/two' ? import('./two.js') : import('./one.js')).then((m) => { document.querySelector('#app').innerHTML = m.html })",
      'src/one.js': "import { up } from './shared.js'\nexport const html = `<i class=\"${up()}\">one</i>`",
      'src/shared.js': "import './shared.css'\nexport const up = () => location.hash + 'up' // not a constant, so it stays a shared chunk",
      'src/two.js': `import './two.css'\nimport { up } from './shared.js'\nexport const html = ${JSON.stringify(SELECTORS.map(([, tag], i) => `<section class="UP s${i}">${tag}x</p></section>`).join(''))}.replaceAll('UP', up())`,
      'src/shared.css': 'section .a.a { color: #0000ff }',
      'src/two.css': SELECTORS.map(([selector], i) => `${selector.replace('S', `section:where(.s${i})`)} { color: #ff0000 }${selector.includes('{') ? ' }' : ''}`).join('\n')
    }
    for (const [name, text] of Object.entries(files)) writeFileSync(join(root, name), text)
  }, ['/two'])
  const flipped = SELECTORS.filter((_, i) => page.flips.some((f) => f.elements.some((e) => e.includes(`section:nth-of-type(${i + 1})`))))
  assert.deepEqual(flipped, SELECTORS, JSON.stringify([page.unclear, page.other], null, 1))
})
