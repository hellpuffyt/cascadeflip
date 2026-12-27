import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PLACES = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/snap/bin/chromium',
  '/usr/bin/microsoft-edge'
]

export async function launch(timeout, path = process.env.CHROME_PATH || PLACES.find((p) => existsSync(p))) {
  if (!path) throw new Error('no Chrome, Chromium or Edge found; give its path with --chrome or CHROME_PATH')
  const profile = mkdtempSync(join(tmpdir(), 'cascadeflip-'))
  const child = spawn(path, [
    '--headless', '--remote-debugging-pipe', `--user-data-dir=${profile}`, '--no-first-run',
    '--no-default-browser-check', '--disable-background-networking', '--disable-component-update', '--disable-extensions',
    '--mute-audio', '--password-store=basic', '--use-mock-keychain', 'about:blank'
  ], {
    stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'],
    detached: true,
    // On Linux a killed Chrome leaves its own temporary folders behind, so they go into the profile, which is deleted.
    env: process.platform === 'linux' ? { ...process.env, TMPDIR: profile } : process.env
  })

  const waiting = new Map()
  const listeners = new Set()
  let nextId = 0
  let gone
  let stderr = ''
  const exited = new Promise((resolve) => child.once('exit', resolve).once('error', resolve))
  // The browser's helpers can outlive it and hold the pipes open, so the whole process group has to go.
  const kill = () => {
    if (!child.pid) return
    try { process.kill(-child.pid, 'SIGKILL') } catch { /* already gone */ }
  }

  function lost(why) {
    gone ??= new Error(why)
    for (const { reject } of waiting.values()) reject(gone)
    waiting.clear()
  }
  child.stderr.setEncoding('utf8').on('data', (text) => { stderr = (stderr + text).slice(-400) })
  child.on('error', (error) => lost(`could not start ${path}: ${error.message}`))
  child.on('exit', (code, signal) => {
    kill()
    setTimeout(() => lost(`the browser stopped (${signal ?? `exit code ${code}`}) ${stderr.trim()}`), 200) // time for its last words
  })
  child.stdio[3].on('error', () => {}) // the exit event carries the reason

  let pending = []
  child.stdio[4].setEncoding('utf8').on('data', (text) => {
    const parts = text.split('\0')
    while (parts.length > 1) {
      const message = JSON.parse(pending.join('') + parts.shift())
      pending = []
      if (message.id) {
        const call = waiting.get(message.id)
        waiting.delete(message.id)
        if (message.error) call?.reject(new Error(`${call.method}: ${message.error.message}`))
        else call?.resolve(message.result)
      } else for (const listener of listeners) listener(message)
    }
    pending.push(parts[0])
  })

  const cleanup = () => {
    kill()
    for (const stream of child.stdio) stream?.destroy()
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch { /* the system clears its temp folder */ }
  }
  process.once('exit', cleanup)
  for (const [signal, code] of [['SIGHUP', 129], ['SIGINT', 130], ['SIGTERM', 143]]) process.once(signal, () => process.exit(code))

  return {
    listeners,
    /** Every call has a limit: a page whose script never returns answers nothing. */
    send(method, params = {}, sessionId, limit = timeout) {
      return new Promise((resolve, reject) => {
        if (gone) return reject(gone)
        const id = ++nextId
        const timer = setTimeout(() => {
          waiting.delete(id)
          reject(new Error(`the browser did not answer in ${timeout / 1000} s (${method})`))
        }, limit)
        const done = (settle) => (value) => { clearTimeout(timer); settle(value) }
        waiting.set(id, { method, resolve: done(resolve), reject: done(reject) })
        child.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0')
      })
    },
    async close() {
      kill()
      await exited
      cleanup()
      process.off('exit', cleanup)
    }
  }
}
