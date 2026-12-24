import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build, createServer, preview } from 'vite'
import { run } from './helpers.js'

test('a real Vite app: blue in development, red in production', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'cascadeflip-vite-')))
  const servers = []
  try {
    cpSync(fileURLToPath(new URL('../examples/vite', import.meta.url)), root, { recursive: true })
    const options = { root, configFile: false, logLevel: 'error', server: { host: '127.0.0.1', port: 0 }, preview: { host: '127.0.0.1', port: 0 } }
    await build(options)
    servers.push(await (await createServer(options)).listen(), await preview(options))
    const addresses = servers.map((s) => `http://127.0.0.1:${s.httpServer.address().port}`)
    const { code, stdout, stderr } = await run([...addresses, '/one', '/two', '--json'], { cwd: root })
    assert.equal(code, 20, stderr)
    const [one, two] = JSON.parse(stdout).pages
    assert.deepEqual([one.flips, one.unclear, one.other, two.unclear, two.other], [[], [], [], [], []])
    assert.equal(two.flips.length, 1)
    const [{ property, development, production }] = two.flips
    assert.deepEqual([property, development.value, development.source, production.value, production.source],
      ['background-color', 'rgb(0, 0, 255)', 'src/button.module.css', 'rgb(255, 0, 0)', 'src/two.module.css'])
    assert.match(production.servedFrom, /^\/assets\/two-.*\.css:1:\d+$/)
  } finally {
    await Promise.all(servers.map((s) => s.close()))
    rmSync(root, { recursive: true, force: true })
  }
})
