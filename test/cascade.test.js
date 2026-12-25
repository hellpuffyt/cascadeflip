import assert from 'node:assert/strict'
import { test } from 'node:test'
import { check, page } from './helpers.js'

// One page with many cases saves starting a browser for each. Every case is [name, sheet a, sheet b, html, expected].
// Development loads a then b, production b then a, so b wins in development.
const CASES = [
  ['equal specificity', '.N1{color:red}', '.N2{color:blue}', '<p class="N1 N2">', { color: '.N1' }],
  ['higher specificity', 'p.N1{color:red}', '.N2{color:blue}', '<p class="N1 N2">', {}],
  ['same value', '.N1{color:red}', '.N2{color:red}', '<p class="N1 N2">', {}],
  ['important beats order', '.N1{color:red!important}', '.N2{color:blue}', '<p class="N1 N2">', {}],
  ['both important', '.N1{color:red!important}', '.N2{color:blue!important}', '<p class="N1 N2">', { color: '.N1' }],
  ['shorthand and longhand', '.N1{border-top-color:red}', '.N2{border:3px solid blue}', '<p class="N1 N2">', { 'border-top-color': '.N1' }],
  ['variable', '.N1{--c:red;background:var(--c)}', '.N2{background:blue}', '<p class="N1 N2">', { 'background-color': '.N1' }],
  ['variable in one longhand', '.N1{--w:9px;border:var(--w) solid red}', '.N2{border-left-width:2px}', '<p class="N1 N2">', { 'border-left-width': '.N1' }],
  ['nested without &', '.N1{.N2{color:red}}', '.N1 .N2{color:blue}', '<div class="N1"><p class="N2"></p></div>', { color: '.N1 .N2' }],
  ['custom property', '.N1{--c:red;color:var(--c)}', '.N2{--c:blue}', '<p class="N1 N2">', { '--c': '.N1' }],
  ['relative unit', '.N1{font-size:20px}.N2{padding-left:2em}', '.N1{font-size:10px}.N2{padding-left:1em}', '<p class="N1 N2">', { 'font-size': '.N1', 'padding-left': '.N2' }],
  ['inline style wins', '.N1{color:red}', '.N2{color:blue}', '<p class="N1 N2" style="color:lime">', {}],
  ['media query off', '@media print{.N1{color:red}}', '.N2{color:blue}', '<p class="N1 N2">', {}],
  ['media query on', '@media screen{.N1{color:red}}', '.N2{color:blue}', '<p class="N1 N2">', { color: '.N1' }],
  ['hidden', '.N1{display:none}', '.N2{display:block}', '<p class="N1 N2">', { display: '.N1' }],
  ['transition', '.N1{color:red}', '.N2{color:blue;transition:color 9s}', '<p class="N1 N2">', { color: '.N1' }],
  ['nested rule', '.N1{&.N2{color:red}}', '.N1.N2{color:blue}', '<p class="N1 N2">', { color: '.N1.N2' }],
  ['ancestor and attribute', '.N1 [title="a b"]{color:red}', '.N1 .N2{color:blue}', '<div class="N1"><p class="N2" title="a b"></p></div>', { color: '.N1 [title="a b"]' }],
  ['escaped name', '.N1\\:x{color:red}', '.N2{color:blue}', '<p class="N1:x N2">', { color: '.N1\\:x' }],
  ['tag case and star', 'P.N1{color:red}', 'p.N2{color:blue}', '<p class="N1 N2">', { color: 'P.N1' }],
  ['named layers, order fixed', '@layer one,two;@layer two{.N1{color:red}}', '@layer one,two;@layer one{.N2{color:blue}}', '<p class="N1 N2">', {}]
]
const at = (text, i) => text.replaceAll('N1', `c${i}a`).replaceAll('N2', `c${i}b`)
const sheet = (side, rename = (s) => s) => CASES.map((c, i) => rename(at(c[side], i))).join('\n')
const body = (rename = (s) => s) => CASES.map((c, i) => `<section>${rename(at(c[3], i))}</section>`).join('')
// The names production gives: no trace of the development name is left.
const scramble = (text) => text.replace(/\bc(\d+)([ab])/g, (_, i, side) => `x${side === 'a' ? 'q' : 'z'}${(Number(i) * 7919 + 13).toString(36)}`)

function found(result) {
  const all = CASES.map(() => ({}))
  for (const flip of result.pages[0].flips) {
    for (const element of flip.elements) all[Number(element.match(/section:nth-of-type\((\d+)\)/)[1]) - 1][flip.property] = flip.production.selector
  }
  return all
}
const files = (first, second, rename) => ({
  '/': page([first, second], body(rename)), '/a.css': sheet(1, rename), '/b.css': sheet(2, rename)
})

for (const [title, rename] of [['same class names', undefined], ['every class renamed', scramble]]) {
  test(`finds exactly the known flips: ${title}`, async () => {
    const result = await check(files('/a.css', '/b.css'), files('/b.css', '/a.css', rename))
    const actual = found(result)
    CASES.forEach(([name, , , , expected], i) => {
      const properties = Object.fromEntries(Object.entries(expected).map(([p, s]) => [p, at(s, i)]))
      assert.deepEqual(actual[i], properties, name)
    })
    assert.deepEqual([result.pages[0].unclear, result.pages[0].other], [[], []], 'order explains every difference')
    assert.equal(result.code, 20)
  })
}

test('html and body count too', async () => {
  const html = page(['/x.css'], '<p>x</p>').replace('<title>', '<html class="a b"><title>')
  const site = (css) => ({ '/': html, '/x.css': css })
  const result = await check(site('.a{color:red}.b{color:blue}'), site('.b{color:blue}.a{color:red}'))
  assert.deepEqual(result.pages[0].flips.map((f) => f.elements), [['html']], 'the children only inherit it')
  assert.deepEqual(result.pages[0].other, [])
})

test('finds nothing when only the class names differ', async () => {
  const result = await check(files('/a.css', '/b.css'), files('/a.css', '/b.css', scramble))
  assert.deepEqual([result.code, result.pages[0].flips, result.pages[0].other], [0, [], []])
})

test('a changed value or a changed selector is not a flip', async () => {
  const html = page(['/x.css'], '<p class="a b">1</p><i class="c d">2</i><b class="e f">3</b>')
  const result = await check(
    { '/': html, '/x.css': '.a{color:red}.b{color:blue} .c{color:red}.d{color:blue} .e{color:red}.f{color:blue}' },
    // green is new; `i.c` wins by specificity; `.f` now says red itself
    { '/': html, '/x.css': '.a{color:red}.b{color:green} i.c{color:red}.d{color:blue} .e{color:red}.f{color:red}' }
  )
  assert.equal(result.code, 2)
  assert.deepEqual(result.pages[0].flips, [])
  assert.deepEqual(result.pages[0].other.map((o) => o.element), ['body > p', 'body > b'])
  assert.deepEqual(result.pages[0].unclear.map((u) => [u.reason, u.elements]), [['order or rewritten selector, cannot tell', ['body > i']]])
})

// [development, production, attributes of the element]
const SPELLINGS = [
  ['[data-state="open"]', '[data-state=open]', 'data-state="open"'],
  ['p:nth-child(2n+1)', 'p:nth-child(odd)', ''],
  ['*.star', '.star', 'class="star"'],
  ['P.tag', 'p.tag', 'class="tag"'],
  ["[title='a b']", '[title="a b"]', 'title="a b"'],
  ['.up  >  .down::before, .up > .down', '.up>.down:before,.up>.down', 'class="down"']
]
test('one selector, two spellings', async () => {
  const html = page(['/x.css'], SPELLINGS.map(([, , attributes], i) => `<section class="up"><p ${attributes} id="s${i}">x</p></section>`).join(''))
  // Each rival is as strong as the selector it meets: :where() adds nothing.
  const rival = (i, tag) => `${tag ? 'p' : ''}${i === 5 ? ':where(#s5).down.down' : `[id]:where(#s${i})`}{color:blue}`
  const css = (side) => SPELLINGS.map((s, i) => {
    const rules = [`${s[side].split(',').map((x) => i === 5 ? x : `${x}:where(#s${i})`).join()}{color:red}`, rival(i, i === 1 || i === 3)]
    return (side ? rules.reverse() : rules).join('')
  }).join('\n')
  const result = await check({ '/': html, '/x.css': css(0) }, { '/': html, '/x.css': css(1) })
  assert.deepEqual([result.pages[0].flips.length, result.pages[0].unclear, result.pages[0].other], [SPELLINGS.length, [], []])
})

test('another state of an element is not another name for its class', async () => {
  const html = (state) => page(['/x.css'], `<main><span class="badge ${state}">x</span></main>`)
  const css = '.badge-old{background:gray}.badge{background:red}.badge-new{background:blue}'
  const result = await check({ '/': html('badge-new'), '/x.css': css }, { '/': html('badge-old'), '/x.css': css })
  assert.deepEqual([result.code, result.pages[0].flips, result.pages[0].unclear.length], [2, [], 1])
})

test('design tokens on :root, written differently by the minifier', async () => {
  const html = page(['/x.css'], '<main><p class="a">1</p><p class="a">2</p></main>')
  const use = '.a{color:var(--text)}'
  const result = await check(
    { '/': html, '/x.css': `:root{--text:#ff0000;--unused:1px;--gap:0.5rem}:root{--text:#0000ff;--unused:2px}${use}` },
    { '/': html, '/x.css': `:root{--text:blue;--unused:2px}:root{--text:red;--unused:1px;--gap:.5rem}${use}` }
  )
  const [flip, ...more] = result.pages[0].flips
  assert.deepEqual([flip.property, flip.elements, flip.development.declaration, flip.production.declaration],
    ['--text', ['html'], '--text: #0000ff', '--text: #ff0000'])
  assert.deepEqual([more, result.pages[0].unclear, result.pages[0].other], [[], [], []], 'an unused variable changes nothing')
})

test('order is not blamed for a missing rule, a new value or another layer order', async () => {
  const html = page(['/x.css'], '<p class="a b">1</p><i class="c d">2</i><b class="e f">3</b><u class="g h">4</u><s class="j k">5</s>')
  const result = await check(
    { '/': html, '/x.css': '.a{color:red}.b{color:blue} .c{color:red}i.d{color:blue} .e{color:red}.f{color:blue} @layer one{.g{color:red}}@layer two{.h{color:blue}} .j{color:red}s.k{color:blue}' },
    // .b and i.d are gone, .e has a new value as well as a new place, layer two now comes first, and s.k moved into a layer
    { '/': html, '/x.css': '.a{color:red} .c{color:red} .f{color:blue}.e{color:green} @layer two{.h{color:blue}}@layer one{.g{color:red}} @layer x{s.k{color:blue}}.j{color:red}' }
  )
  assert.deepEqual([result.code, result.pages[0].flips], [2, []])
  assert.deepEqual(result.pages[0].other.map((o) => o.element), ['body > i', 'body > b', 'body > u', 'body > s'])
  assert.deepEqual(result.pages[0].unclear.map((u) => [u.reason, u.elements]), [['order or missing rule, cannot tell', ['body > p']]])
})

// [name, development, production, what the tool says]
const DOUBTFUL = [
  ['the winner moved into a layer', '.N1{color:red}.N2{color:blue}', '.N1{color:red}@layer x{.N2{color:blue}}', 'other'],
  ['both rules had one selector and one is gone', '.N1{color:red}.N1{color:blue}', '.N1{color:red}', 'missing'],
  ['a media query stopped matching', '.N1{color:red}@media(min-width:600px){.N1{color:blue}}', '.N1{color:red}@media(min-width:1400px){.N1{color:blue}}', 'missing'],
  ['a supports query stopped matching', '.N1{color:red}@supports(color:red){.N1{color:blue}}', '.N1{color:red}@supports(foo:bar){.N1{color:blue}}', 'missing'],
  ['one of two winners is gone', '.N2{color:green}.N1{color:red}.N2{color:blue}', '.N2{color:green}.N1{color:red}', 'missing'],
  ['a media query started matching', '.N1{color:red}.N2{color:blue}@media(min-width:1400px){.N1{color:red}}', '.N1{color:red}.N2{color:blue}@media(min-width:600px){.N1{color:red}}', 'added'],
  ['one selector, new value', '.N1{color:red}.N1{color:blue}', '.N1{color:red}.N1{color:red}', 'changed'],
  ['a variable, one selector, new value', '.N1{--v:red;color:var(--v)}.N1{--v:blue}', '.N1{--v:red;color:var(--v)}.N1{--v:red}', 'changed']
]
test('no proven flip when something besides the order changed', async () => {
  const html = page(['/x.css'], DOUBTFUL.map((_, i) => `<section><p class="c${i}a c${i}b">x</p></section>`).join(''))
  const css = (side) => DOUBTFUL.map((c, i) => at(c[side], i)).join('\n')
  const result = await check({ '/': html, '/x.css': css(1) }, { '/': html, '/x.css': css(2) })
  const [{ flips, unclear, other }] = result.pages
  const said = DOUBTFUL.map(([name], i) => {
    const element = `body > section:nth-of-type(${i + 1}) > p`
    const reason = unclear.find((u) => u.elements.includes(element))?.reason
    return [name, reason ? reason.match(/^order or (\w+) .*, cannot tell$/)[1] : other.some((o) => o.element === element) ? 'other' : 'nothing']
  })
  assert.deepEqual(said, DOUBTFUL.map(([name, , , expected]) => [name, expected]))
  assert.deepEqual([result.code, flips], [2, []])
})

test('exit codes: unclear alone is 2, or 0 if accepted, and a flip is always 20', async () => {
  const html = page(['/x.css'], '<p class="a">x</p><i class="b c">y</i>')
  const site = (css) => ({ '/': html, '/x.css': css })
  const unclear = [site('.a{color:red}.a{color:blue}'), site('.a{color:red}')]
  const both = [site('.a{color:red}.a{color:blue}.b{color:red}.c{color:blue}'), site('.a{color:red}.c{color:blue}.b{color:red}')]
  const codes = []
  for (const [pair, args] of [[unclear, []], [unclear, ['--allow-unclear']], [both, []], [both, ['--allow-unclear']]]) {
    const { code, pages } = await check(...pair, args)
    codes.push([code, pages[0].flips.length, pages[0].unclear.length])
  }
  assert.deepEqual(codes, [[2, 0, 1], [0, 0, 1], [20, 1, 1], [20, 1, 1]])
})

test('reads a page whose styles and content arrive late, by script', async () => {
  const late = (order) => ({
    '/': '<!doctype html><title>t</title><body><div id="app"></div><script type="module">import("/late.js")</script>',
    '/late.js': { delay: 900, type: 'text/javascript', body: `for (const css of ${JSON.stringify(order)}) document.head.append(Object.assign(document.createElement('style'), { textContent: css })); document.querySelector('#app').innerHTML = '<p class="a b">x</p>'` }
  })
  const result = await check(late(['.a{color:red}', '.b{color:blue}']), late(['.b{color:blue}', '.a{color:red}']))
  assert.equal(result.pages[0].flips.length, 1)
})

// Random pages, checked against a small cascade model written only for this test.
test('agrees with a model on random stylesheets', async () => {
  let seed = 20261224
  const random = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n }
  const properties = { color: ['red', 'blue', 'green'], 'text-align': ['left', 'center', 'right'], 'z-index': ['1', '2', '3'], 'font-weight': ['100', '400', '900'] }
  const rules = Array.from({ length: 60 }, (_, i) => {
    const property = Object.keys(properties)[random(4)]
    return { name: `r${i}`, tag: random(4) === 0, file: random(6), property, value: properties[property][random(3)] }
  })
  const elements = Array.from({ length: 80 }, () => [...new Set(Array.from({ length: 12 }, () => random(60)))])
  const inFiles = (order) => order.flatMap((file) => rules.filter((r) => r.file === file))
  const orders = [[0, 1, 2, 3, 4, 5], [3, 1, 5, 0, 4, 2]]
  const wins = (order, element, property) => inFiles(order).filter((r) => r.property === property && element.includes(rules.indexOf(r)))
    .reduce((best, r) => !best || r.tag >= best.tag ? r : best, undefined)
  const expected = []
  elements.forEach((element, i) => {
    for (const property of Object.keys(properties)) {
      const [a, b] = orders.map((order) => wins(order, element, property))
      if (a && a.value !== b.value) expected.push(`${i + 1} ${property} ${a.name} ${b.name}`)
    }
  })
  const site = (order, prefix) => ({
    '/': page(order.map((f) => `/${f}.css`), elements.map((e) => `<p class="${e.map((i) => prefix + rules[i].name).join(' ')}">x</p>`).join('')),
    ...Object.fromEntries(order.map((f) => [`/${f}.css`, rules.filter((r) => r.file === f).map((r) => `${r.tag ? 'p' : ''}.${prefix}${r.name}{${r.property}:${r.value}}`).join('')]))
  })
  const result = await check(site(orders[0], ''), site(orders[1], 'z'))
  const actual = result.pages[0].flips.flatMap((f) => f.elements.map((e) =>
    `${e.match(/\((\d+)\)/)[1]} ${f.property} ${f.development.selector.replace(/^p?\./, '')} ${f.production.selector.replace(/^p?\./, '')}`))
  assert.ok(expected.length > 40, `the model expects only ${expected.length} flips`)
  assert.deepEqual(actual.sort(), expected.sort())
  assert.deepEqual(result.pages[0].other, [])
})
