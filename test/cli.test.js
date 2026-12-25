import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chmodSync, cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { BIN, check, page, run, serve } from './helpers.js'

const folder = mkdtempSync(join(tmpdir(), 'cascadeflip-test-'))
after(() => rmSync(folder, { recursive: true, force: true }))
const site = await serve({
  '/busy': page([], '<p>x</p><script>setTimeout(() => { for (;;); }, 300)</script>'), '/login': page([], '<p>x</p>'),
  '/account': page([], '<script>location.replace("/login")</script>'),
  '/': page([], '<p>x</p>'), '/empty': page([], ''), '/broken': { status: 500, body: page([], '<p>x</p>') },
  '/long': page([], '<ul>' + '<li>x</li>'.repeat(20) + '</ul>'), '/stuck': page([], '<script>setInterval(() => document.body.append("x", document.createElement("b")), 50)</script>')
})
after(() => site.close())

function program(name, text) {
  const path = join(folder, name)
  writeFileSync(path, `#!/bin/sh\n${text}\n`)
  chmodSync(path, 0o755)
  return path
}

/** Waits for a value, up to 10 seconds. */
async function until(get) {
  for (const end = Date.now() + 10_000; ;) {
    try { const value = get(); if (value) return value } catch { /* not yet */ }
    assert.ok(Date.now() < end, 'waited too long')
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}
const gone = (pid) => until(() => { try { process.kill(pid, 0) } catch { return true } })

const failures = {
  'no arguments': [[]],
  'unknown option': [[site.url, site.url, '--nope']],
  'not an address': [['shop', site.url]],
  'another scheme': [['file:///etc/hosts', site.url]],
  'a path that leaves the site': [[site.url, site.url, 'http://example.invalid/']],
  'bad viewport': [[site.url, site.url, '--viewport', '0x800']],
  'a timeout longer than a timer': [[site.url, site.url, '--timeout', '9999999'], /at most 2147483/],
  'nobody listens': [[site.url, 'http://127.0.0.1:1'], /ERR_/],
  'HTTP 500': [[site.url, site.url, '/broken'], /HTTP 500/],
  'HTTP 404': [[site.url, site.url, '/gone'], /HTTP 404/],
  'empty page': [[site.url, `${site.url}/empty`], /empty/],
  'unrelated pages': [[site.url, `${site.url}/long`], /differ too much/],
  'a page that never settles': [[`${site.url}/stuck`, site.url, '--timeout', '2'], /did not settle/],
  'a script that never returns': [[`${site.url}/busy`, site.url, '--timeout', '3'], /did not settle|did not answer/],
  'a browser that never answers': [[site.url, site.url, '--timeout', '1', '--chrome', program('silent', 'exec sleep 30')], /did not answer in 1 s/],
  'no such browser': [[site.url, site.url, '--chrome', join(folder, 'none')], /could not start/],
  'a browser that quits': [[site.url, site.url, '--chrome', program('quits', 'echo no display >&2; exit 1')], /exit code 1.*no display/s],
  'a browser that crashes': [[site.url, site.url, '--chrome', program('crashes', 'kill -SEGV $$')], /SIGSEGV/]
}
for (const [name, [args, message = /./]] of Object.entries(failures)) {
  test(`exit code 2: ${name}`, async () => {
    const result = await run(args)
    assert.equal(result.code, 2, result.stderr)
    assert.equal(result.stdout, '')
    assert.match(result.stderr, /^cascadeflip: /)
    assert.match(result.stderr, message)
  })
}

const root = fileURLToPath(new URL('..', import.meta.url))
const bugs = {
  'a crash while loading': 'throw new Error("bug")',
  'a syntax error': 'export const = ',
  'a rejected promise nobody waits for': 'export const main = () => { Promise.reject(new Error("bug")); return new Promise(() => setInterval(() => {}, 1000)) }',
  'an exception in a callback': 'export const main = () => new Promise(() => setTimeout(() => { throw new TypeError("bug") }))',
  'work that never finishes': 'export const main = () => new Promise(() => {})'
}
for (const [name, code] of Object.entries(bugs)) {
  test(`exit code 2 when the program itself is broken: ${name}`, async () => {
    const copy = mkdtempSync(join(folder, 'copy-'))
    for (const part of ['bin', 'package.json']) cpSync(join(root, part), join(copy, part), { recursive: true })
    cpSync(join(root, 'src'), join(copy, 'src'), { recursive: true })
    writeFileSync(join(copy, 'src/cli.js'), code)
    assert.equal((await run([], { bin: join(copy, 'bin/cascadeflip.js') })).code, 2)
  })
}

test('a clean answer says what was not checked, and warns about a login page', async () => {
  const plain = await run([site.url, site.url])
  assert.equal(plain.code, 0)
  assert.match(plain.stdout, /\nNot checked: pseudo-elements, hover and focus, shadow DOM, iframes, navigation inside the app, other window sizes, image addresses, keyframes\.\n$/)
  assert.doesNotMatch(plain.stdout, /Warning/)
  const moved = await run([site.url, site.url, '/account'])
  assert.match(moved.stdout, /\/login\n {2}Warning: both addresses led to another one/)
  const json = JSON.parse((await run([site.url, site.url, '/account', '--json'])).stdout)
  assert.deepEqual([json.notChecked.length, json.pages[0].redirected], [8, true])
})

test('a page that hangs while it is compared', async () => {
  const slow = await serve({ '/': page([], '<p>x</p><script>setTimeout(() => { for (;;); }, 2500)</script>') })
  const result = await run([slow.url, site.url, '--wait', '1200', '--timeout', '6'])
  slow.close()
  assert.equal(result.code, 2)
  assert.match(result.stderr, /did not (answer|settle)/)
})

test('--help and --version answer with 0', async () => {
  assert.match((await run(['--help'])).stdout, /Exit codes/)
  const { code, stdout } = await run(['--version'])
  assert.deepEqual([code, stdout], [0, '0.1.0\n'])
})

test('does not wait for helpers that outlive the browser', async () => {
  const start = Date.now()
  const { code, stderr } = await run([site.url, site.url, '--chrome', program('helpers', `sleep 30 & echo $! > '${folder}/helper'; exit 7`)])
  assert.equal(code, 2)
  assert.match(stderr, /exit code 7/)
  assert.ok(Date.now() - start < 20_000)
  await gone(Number(readFileSync(join(folder, 'helper'), 'utf8')))
})

for (const [signal, exit] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) test(`${signal} stops the browser too`, async () => {
  const temp = mkdtempSync(join(folder, 'int-'))
  const chrome = program(`waits${exit}`, `echo $$ > '${folder}/waits${exit}.pid'; exec sleep 30`)
  const child = spawn(process.execPath, [BIN, site.url, site.url, '--chrome', chrome], { env: { ...process.env, TMPDIR: temp } })
  const ended = new Promise((resolve) => child.on('exit', resolve))
  const pid = await until(() => Number(readFileSync(join(folder, `waits${exit}.pid`), 'utf8')))
  child.kill(signal)
  assert.equal(await ended, exit)
  await gone(pid)
  assert.deepEqual(readdirSync(temp), [])
})

test('stops soon after the answer and leaves no profile behind', async () => {
  const temp = mkdtempSync(join(folder, 'tmp-'))
  const start = Date.now()
  const { code } = await run([site.url, site.url, '--timeout', '600'], { env: { TMPDIR: temp } })
  assert.equal(code, 0)
  assert.ok(Date.now() - start < 60_000)
  assert.deepEqual(readdirSync(temp), [])
})

// ESC, C1 CSI, right-to-left override, zero-width space, newline and a line separator, all chosen by the page.
const evil = 'a\u001b[31m\u009b2J\u202e\u200b\u2028'
const css = (text) => text.replace(/[^\x20-\x7e]/g, (c) => `\\${c.codePointAt(0).toString(16)} `).replace('[', '\\[')
const visible = /^[\x20-\x7e\n]*$/
test('nothing a page chooses reaches the terminal raw', async () => {
  const sheet = (order) => {
    const rules = [`.${css(evil)}{font-family:"${css(evil)}"}`, '.b{font-family:serif}']
    return (order ? rules : rules.reverse()).join('\n') + `\n/*# sourceMappingURL=data:application/json,${encodeURIComponent(JSON.stringify({ version: 3, sources: [`src/${evil}\n.css`], names: [], mappings: 'AAAA' }))} */`
  }
  const files = (order) => ({ '/': page(['/x.css'], `<p class="${evil} b">x</p>`), '/x.css': sheet(order) })
  const json = await check(files(true), files(false))
  assert.equal(json.pages[0].flips.length, 1)
  assert.equal(json.pages[0].flips[0].production.source, `src/${evil}\n.css:1`, 'JSON keeps the real name')
  assert.match(json.stdout, visible)

  const servers = [await serve(files(true)), await serve(files(false))]
  const text = await run(servers.map((s) => s.url))
  servers.forEach((s) => s.close())
  assert.equal(text.code, 20)
  assert.match(text.stdout, visible)
  assert.match(text.stdout, /\\u\{1b\}/)
  const error = await run([site.url, `${site.url}/${evil}`])
  assert.equal(error.code, 2)
  assert.match(error.stderr, visible)
  assert.match((await run([evil, evil])).stderr, visible)
})
