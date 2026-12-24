import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'

export const BIN = fileURLToPath(new URL('../bin/cascadeflip.js', import.meta.url))

/** Serves { '/path': 'body' } or { '/path': { status, type, body } }. */
export async function serve(files) {
  const types = { css: 'text/css', js: 'text/javascript', map: 'application/json' }
  const server = createServer((request, response) => {
    const file = files[decodeURIComponent(request.url.split('?')[0])]
    if (file === undefined) return response.writeHead(404).end('not here')
    const { status = 200, body = file, type = types[request.url.split('.').at(-1)] ?? 'text/html; charset=utf-8', delay = 0 } = file
    setTimeout(() => response.writeHead(status, { 'content-type': type }).end(body), delay)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close() } }
}

export function run(args, { bin = BIN, env = {}, cwd } = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [bin, ...args], { cwd, env: { ...process.env, ...env } })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8').on('data', (text) => { stdout += text })
    child.stderr.setEncoding('utf8').on('data', (text) => { stderr += text })
    child.on('close', (code) => resolve({ code, stdout, stderr }))
  })
}

/** Runs the tool on pages given as [development files, production files] and returns its JSON. */
export async function check(development, production, args = []) {
  const servers = [await serve(development), await serve(production)]
  try {
    const result = await run([...servers.map((s) => s.url), ...args, '--json'])
    if (result.code !== 0 && result.code !== 20) throw new Error(`exit ${result.code}: ${result.stderr}`)
    return { ...result, pages: JSON.parse(result.stdout).pages }
  } finally {
    servers.forEach((s) => s.close())
  }
}

export const page = (sheets, body) => `<!doctype html><title>test</title>${sheets.map((s) => `<link rel="stylesheet" href="${s}">`).join('')}<body>${body}`
