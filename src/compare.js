/** Declarations for one element, weakest first, the way the browser sorted them. Longhands only. */
async function declarations(page, { matchedCSSRules = [] }) {
  const found = new Map()
  for (const [order, { rule, matchingSelectors }] of matchedCSSRules.entries()) {
    if (rule.origin !== 'regular') continue
    const matching = matchingSelectors.map((i) => rule.selectorList.selectors[i])
    if (!matching[0]?.specificity) throw new Error('this browser is too old: it does not report specificity')
    const weight = ({ specificity: { a, b, c } }) => [a, b, c].map((n) => String(n).padStart(6, '0')).join()
    const specificity = matching.map(weight).sort().at(-1)
    const selectors = matching.filter((s) => weight(s) === specificity).map((s) => unnest(s.text, rule.nestingSelectors))
    const spelled = []
    for (const selector of selectors) spelled.push(await page.spell(selector))
    const written = []
    for (const p of rule.style.cssProperties) {
      if (!p.range || p.disabled || p.parsedOk === false) continue
      // With var() the browser does not say which longhands a shorthand sets.
      const sets = p.longhandProperties?.map((l) => l.name) ?? (p.value.includes('var(') && !p.name.startsWith('--') ? await page.longhands(p.name) : [p.name])
      written.push({ ...p, sets: new Set([p.name, ...sets]) })
    }
    const own = new Map()
    for (const property of rule.style.cssProperties) {
      if (property.disabled || property.parsedOk === false) continue
      const previous = own.get(property.name)
      if (previous?.important && !property.important) continue
      const source = written.findLast((p) => p.sets.has(property.name) && Boolean(p.important) === Boolean(property.important))
      if (!source) continue
      own.set(property.name, {
        important: Boolean(property.important),
        written: { name: source.name, value: source.value.replace(/\s*!\s*important\s*$/i, '') },
        place: { sheet: rule.styleSheetId, line: source.range.startLine, column: source.range.startColumn }
      })
    }
    for (const [name, declaration] of own) {
      const rank = JSON.stringify([declaration.important, rule.layers?.map((l) => l.text), rule.scopes?.map((s) => s.text), specificity])
      if (!found.has(name)) found.set(name, [])
      found.get(name).push({ ...declaration, order, rank, selectors, spelled, layer: JSON.stringify(rule.layers ?? []) })
    }
  }
  return found
}

function winner(list, inline, name) {
  const important = list.filter((d) => d.important)
  // Between important declarations the first layer is the strongest.
  if (important.length) return important.findLast((d) => d.layer === important[0].layer)
  if (inline?.cssProperties.some((p) => p.name === name && !p.disabled)) return
  return list.at(-1)
}

/** `.card { &:hover {} }` as the browser reads it: one plain selector. Parents come innermost first. */
function unnest(selector, parents = []) {
  return parents.reduce((inner, parent) => {
    const outer = parent.includes(',') ? `:is(${parent})` : parent
    return inner.includes('&') ? inner.replaceAll('&', outer) : `${outer} ${inner}`
  }, selector)
}

/**
 * Learns how one build renamed the classes, ids and marker attributes of the other. The two builds render
 * the same markup, so the names on a pair of elements correspond by position. A name with two candidates is left out.
 * So is one that the other build's stylesheets know too: then the element has another state, not another name.
 */
export function learnNames(pairs, css, cssThere) {
  const used = namesIn(css)
  const usedThere = namesIn(cssThere)
  const names = new Map()
  for (const [from, to] of pairs) {
    const left = from.filter((name) => !to.includes(name))
    const right = to.filter((name) => !from.includes(name))
    const add = (a, b) => names.set(a, names.has(a) && names.get(a) !== b ? null : b)
    for (const name of from) if (to.includes(name)) add(name, name)
    if (left.length === right.length) left.forEach((name, i) => { if (name[0] === right[i][0] && !used.has(right[i]) && !usedThere.has(name)) add(name, right[i]) })
  }
  const targets = [...names.values()]
  const twice = new Set(targets.filter((t, i) => t && targets.indexOf(t) !== i))
  return new Map([...names].filter(([, to]) => to && !twice.has(to)))
}

const unescape = (name) => name.replace(/\\([0-9a-f]{1,6})\s?|\\(.)/gi, (_, code, char) => char ?? String.fromCodePoint(Math.min(parseInt(code, 16), 0x10ffff)))

/** Every class, id and bare attribute in a stylesheet. Taking a colour or a file ending for a name does no harm. */
const namesIn = (css) => new Set(Array.from(css.matchAll(/[.#](?:\\[0-9a-f]{1,6}\s?|\\.|[\w-]|[^\0-\x7f])+|\[[\w-]+\]/gi), ([name]) => unescape(name)))

const NAMES = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\[[\w-]+\]|\[(?:"[^"]*"|'[^']*'|[^\]"'])*\]|([.#])((?:\\[0-9a-f]{1,6}\s?|\\.|[\w-]|[^\0-\x7f])+)/gi

/** A selector in one spelling, with every name passed through `names`. */
export function canonical(selector, names = new Map()) {
  const kept = []
  const keep = (text) => `\0${kept.push(text) - 1}\0`
  return selector
    .replace(NAMES, (whole, mark, name) => {
      if (mark) {
        const plain = mark + unescape(name)
        return keep(JSON.stringify(names.get(plain) ?? plain))
      }
      return keep(names.get(whole) ?? whole.replaceAll("'", '"'))
    })
    .toLowerCase()
    .replace(/(?<!\|)\*(?=[\0:])/g, '') // *.a is .a
    .replace(/:is\(((?:\0\d+\0)+)\)/g, '$1') // .a:is(.b) is .a.b
    .replace(/\s+/g, ' ')
    .replace(/ ?([>+~,()]) ?/g, '$1')
    .replace(/::(before|after|first-line|first-letter)/g, ':$1')
    .replace(/\0(\d+)\0/g, (_, i) => kept[i])
    .trim()
}

const sameRule = (dev, production, names, theirNames) => {
  const theirs = new Set(production.spelled.map((s) => canonical(s, theirNames)))
  return dev.important === production.important &&
    dev.spelled.some((s) => theirs.has(canonical(s, names)))
}

/**
 * Is the order to blame? In production the two rules must be equally strong and stand the other way round.
 * Returns nothing if something else decided, and a `doubt` if a rule came or went, because then nobody can tell.
 */
function judge(wins, loses, winsThere, ours, theirs, names) {
  const copies = (rule) => [ours.filter((d) => sameRule(d, rule, names, names)).length, theirs.filter((d) => sameRule(rule, d, names)).length]
  const [had, has] = copies(wins)
  if (has < had) return { doubt: 'order or missing rule, cannot tell' }
  const beaten = theirs.findLast((d) => d.order < winsThere.order && d.rank === winsThere.rank && sameRule(wins, d, names))
  if (!beaten) return
  const [hadLoser, hasLoser] = copies(loses)
  if (hasLoser > hadLoser) return { doubt: 'order or added rule, cannot tell' }
  // With one selector for both, only the values can show which is which.
  return { beaten, twins: sameRule(wins, loses, names, names) }
}
const CHANGED = 'order or changed value, cannot tell'

// Addresses of images and fonts differ between builds, so they do not count as a difference.
const comparable = (value) => value.replace(/url\((?:"[^"]*"|'[^']*'|[^)]*)\)/g, 'url()')

export async function compare(dev, production) {
  const before = await dev.snapshot()
  const target = await production.snapshot()
  const indexInProduction = new Map(target.paths.map((path, i) => [path, i]))
  const pairs = before.paths.map((path, i) => [i, indexInProduction.get(path)]).filter(([, j]) => j !== undefined)
  const elements = { development: before.paths.length, production: target.paths.length, paired: pairs.length }
  if (Math.min(elements.development, elements.production) < 3) throw new Error(`a page is empty: ${before.url} has ${elements.development - 2} elements, ${target.url} has ${elements.production - 2}`)
  if (pairs.length * 2 < Math.max(elements.development, elements.production)) {
    throw new Error(`the two pages differ too much: only ${pairs.length} elements of ${elements.development} in ${before.url} and ${elements.production} in ${target.url} match`)
  }
  const names = learnNames(pairs.map(([i, j]) => [before.tokens[i], target.tokens[j]]), await dev.css(), await production.css())

  const column = new Map(target.properties.map((name, i) => [name, i]))
  const wanted = (j, name) => target.strings[target.values[j][column.get(name)]]
  const differing = (snapshot, i, j) => snapshot.properties.filter((name, k) => column.has(name) &&
    comparable(snapshot.strings[snapshot.values[i][k]]) !== comparable(wanted(j, name)))

  const flips = new Map()
  const unclear = new Map()
  async function report(i, name, value, wantedValue, { wins, loses, winsThere, doubt }) {
    const flip = {
      property: name,
      ...(doubt && { reason: doubt }),
      development: { value, selector: wins.selectors[0], declaration: `${wins.written.name}: ${wins.written.value}`, source: await dev.locate(wins.place) },
      production: { value: wantedValue, selector: loses.selectors[0], declaration: `${loses.written.name}: ${loses.written.value}`, source: await dev.locate(loses.place), servedFrom: await production.locate(winsThere.place) }
    }
    const key = JSON.stringify(flip)
    const list = doubt ? unclear : flips
    if (!list.has(key)) list.set(key, { ...flip, elements: [] })
    list.get(key).elements.push(before.paths[i])
  }
  const differences = async () => {
    const now = await dev.snapshot()
    return new Set(pairs.flatMap(([i, j]) => differing(now, i, j).map((name) => `${i} ${name}`)))
  }

  /** The same proof backwards: if the beaten variable wins in production, do these styles become those of development? */
  async function undone(j, { beaten }, settled) {
    const style = await production.style(j)
    await production.force(j, [beaten.written], [])
    const now = await production.snapshot()
    await production.restore(j, style)
    const partner = new Map(pairs)
    return settled.every((key) => {
      const [i, name] = key.split(' ')
      return comparable(now.strings[now.values[partner.get(Number(i))][column.get(name)]]) ===
        comparable(before.strings[before.values[i][before.properties.indexOf(name)]])
    })
  }

  // Parents come first and keep the production value, so a child that only inherits it stops differing.
  for (const [i, j] of pairs) {
    const changed = differing(before, i, j)
    const variables = Object.keys(before.variables[i]).filter((name) => (target.variables[j][name] ?? before.variables[i][name]) !== before.variables[i][name])
    if (!changed.length && !variables.length) continue
    const here = await dev.matched(i)
    const there = await production.matched(j)
    const ours = await declarations(dev, here)
    const theirs = await declarations(production, there)
    const suspect = (name) => {
      const wins = winner(ours.get(name) ?? [], here.inlineStyle, name)
      const winsThere = winner(theirs.get(name) ?? [], there.inlineStyle, name)
      if (!wins || !winsThere) return
      const weaker = ours.get(name).filter((d) => d.order < wins.order && d.rank === wins.rank)
      // Is production's winner none of the development rules? Then its selector may have been rewritten.
      if (weaker.length && !ours.get(name).some((d) => sameRule(d, winsThere, names))) {
        return { name, wins, winsThere, loses: weaker.at(-1), doubt: 'order or rewritten selector, cannot tell' }
      }
      const loses = weaker.findLast((d) => sameRule(d, winsThere, names))
      const verdict = loses && judge(wins, loses, winsThere, ours.get(name), theirs.get(name), names)
      if (verdict) return { name, wins, loses, winsThere, ...verdict }
    }

    // Builds write the same variable differently (#ff0000, red), so its text proves nothing. What counts is that
    // elements which use it change to what production shows, and that none moves away from it.
    for (const s of variables.map(suspect).filter(Boolean)) {
      const wrong = await differences()
      const style = await dev.style(i)
      await dev.force(i, [s.loses.written], [])
      const left = await differences()
      if (left.size < wrong.size && [...left].every((d) => wrong.has(d))) {
        if (s.twins && !await undone(j, s, [...wrong].filter((d) => !left.has(d)))) s.doubt = CHANGED
        await report(i, s.name, before.variables[i][s.name], target.variables[j][s.name], s)
      } else await dev.restore(i, style)
    }

    // The proof: on the development page, let the losing rule win. The result has to be what production shows.
    const suspects = changed.map(suspect).filter(Boolean)
    if (!suspects.length) continue
    const style = await dev.style(i)
    const now = await dev.force(i, [], suspects.map((s) => s.name))
    // A flip further up can have settled this one already.
    let proven = suspects.filter((s, k) => comparable(now[k]) !== comparable(wanted(j, s.name)))
    while (proven.length) {
      const values = await dev.force(i, proven.map((s) => s.loses.written), proven.map((s) => s.name))
      const right = proven.filter((s, k) => comparable(values[k]) === comparable(wanted(j, s.name)))
      if (right.length === proven.length) break
      await dev.restore(i, style)
      proven = right
    }
    const twins = proven.filter((s) => s.twins)
    if (twins.length) {
      const styleThere = await production.style(j)
      const values = await production.force(j, twins.map((s) => s.beaten.written), twins.map((s) => s.name))
      await production.restore(j, styleThere)
      twins.forEach((s, k) => { if (comparable(values[k]) !== comparable(now[suspects.indexOf(s)])) s.doubt = CHANGED })
    }
    for (const s of proven) await report(i, s.name, now[suspects.indexOf(s)], wanted(j, s.name), s)
  }

  const after = await dev.snapshot()
  const other = pairs.map(([i, j]) => ({ element: before.paths[i], properties: differing(after, i, j) })).filter((o) => o.properties.length)
  return { development: before.url, production: target.url, elements, flips: [...flips.values()], unclear: [...unclear.values()], other }
}
