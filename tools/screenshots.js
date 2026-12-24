// Runs a command and draws what it printed, or photographs a page. Nothing is edited.
//   node tools/screenshots.js text NAME COMMAND     docs/images/NAME-light.png and NAME-dark.png
//   node tools/screenshots.js pages NAME URL URL    the two pages side by side
//   node tools/screenshots.js social COMMAND        docs/images/social-preview.png
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { launch } from '../src/chrome.js'

const [kind, ...rest] = process.argv.slice(2)
const escape = (text) => text.replace(/[&<]/g, (c) => c === '&' ? '&amp;' : '&lt;')
const execute = (command) => {
  const { stdout, stderr, status } = spawnSync('sh', ['-c', command], { encoding: 'utf8' })
  return `<b>$ ${escape(command)}</b>\n${escape(stdout + stderr)}<b>$ echo $?</b>\n${status}`
}
const looks = { light: ['#ffffff', '#1f2328', '#d1d9e0', '#0969da'], dark: ['#0d1117', '#e6edf3', '#3d444d', '#4493f8'] }
const frame = ([back, text, line, accent], content, style = '') => `<!doctype html><meta charset="utf-8"><style>
  * { margin: 0; box-sizing: border-box } body { width: max-content; font: 14px/1.5 Menlo, "DejaVu Sans Mono", monospace; background: ${back}; color: ${text} }
  #shot { padding: 18px 22px; border: 1px solid ${line} } pre { font: inherit } b { color: ${accent} } ${style}</style><div id="shot">${content}</div>`

const browser = await launch(60_000)
async function shoot({ url, html, file, width = 1400, height = 900, whole }) {
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true })
  const send = (method, params) => browser.send(method, params, sessionId)
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: whole ? 1 : 2, mobile: false })
  if (url) {
    await send('Page.navigate', { url })
    await new Promise((resolve) => setTimeout(resolve, 3000))
  } else {
    const { frameTree } = await send('Page.getFrameTree')
    await send('Page.setDocumentContent', { frameId: frameTree.frame.id, html })
  }
  const measure = `(async () => { await Promise.all([...document.images].map((i) => i.decode())); const r = document.querySelector('#shot').getBoundingClientRect(); return { x: 0, y: 0, width: Math.ceil(r.width), height: Math.ceil(r.height), scale: 1 } })()`
  const clip = whole || url ? { x: 0, y: 0, width, height, scale: 1 } : (await send('Runtime.evaluate', { expression: measure, awaitPromise: true, returnByValue: true })).result.value
  const { data } = await send('Page.captureScreenshot', { format: 'png', clip })
  await send('Page.close')
  if (file) {
    writeFileSync(new URL(`../docs/images/${file}`, import.meta.url), Buffer.from(data, 'base64'))
    console.log(`${file} ${clip.width}x${clip.height}`)
  }
  return `data:image/png;base64,${data}`
}

try {
  if (kind === 'text') {
    const output = execute(rest[1])
    for (const [name, colours] of Object.entries(looks)) await shoot({ html: frame(colours, `<pre>${output}</pre>`), file: `${rest[0]}-${name}.png` })
  } else if (kind === 'pages') {
    const shots = []
    for (const url of rest.slice(1)) shots.push(`<figure><figcaption>${escape(url)}</figcaption><img src="${await shoot({ url, width: 300, height: 110 })}" width="300"></figure>`)
    for (const [name, colours] of Object.entries(looks)) {
      await shoot({ html: frame(colours, shots.join(''), `#shot { display: flex; gap: 20px } figcaption { margin-bottom: 8px; font-size: 13px } img { display: block; border: 1px solid ${colours[2]} }`), file: `${rest[0]}-${name}.png` })
    }
  } else if (kind === 'social') {
    const output = execute(rest[0])
    await shoot({ html: frame(looks.dark, `<h1>cascadeflip</h1><p>Finds CSS that changes in production only because the stylesheets load in another order.</p><pre>${output}</pre>`,
      '#shot { width: 1280px; height: 640px; padding: 40px 56px; border: 0; overflow: hidden } h1 { font: 700 60px/1.1 system-ui } p { font: 25px/1.4 system-ui; margin: 8px 0 22px } pre { font-size: 19px; line-height: 1.42 }'), file: 'social-preview.png', width: 1280, height: 640, whole: true })
  } else throw new Error('first argument: text, pages or social')
} finally {
  await browser.close()
}
