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
    const written = []
    for (const p of rule.style.cssProperties) {
      if (!p.range || p.disabled || p.parsedOk === false || p.name.startsWith('--')) continue
      // With var() the browser does not say which longhands a shorthand sets.
      const sets = p.longhandProperties?.map((l) => l.name) ?? (p.value.includes('var(') ? await page.longhands(p.name) : [p.name])
      written.push({ ...p, sets: new Set([p.name, ...sets]) })
    }
    const own = new Map()
    for (const property of rule.style.cssProperties) {
      if (property.disabled || property.parsedOk === false || property.name.startsWith('--')) continue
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
      found.get(name).push({ ...declaration, order, rank, selectors, layer: JSON.stringify(rule.layers ?? []) })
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
 */
export function learnNames(pairs) {
  const names = new Map()
  for (const [from, to] of pairs) {
    const left = from.filter((name) => !to.includes(name))
    const right = to.filter((name) => !from.includes(name))
    const add = (a, b) => names.set(a, names.has(a) && names.get(a) !== b ? null : b)
    for (const name of from) if (to.includes(name)) add(name, name)
    if (left.length === right.length) left.forEach((name, i) => { if (name[0] === right[i][0]) add(name, right[i]) })
  }
  const targets = [...names.values()]
  const twice = new Set(targets.filter((t, i) => t && targets.indexOf(t) !== i))
  return new Map([...names].filter(([, to]) => to && !twice.has(to)))
}

const NAMES = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\[[\w-]+\]|\[(?:"[^"]*"|'[^']*'|[^\]"'])*\]|([.#])((?:\\[0-9a-f]{1,6}\s?|\\.|[\w-]|[^\0-\x7f])+)/gi

/** A selector in one spelling, with every name passed through `names`. */
export function canonical(selector, names = new Map()) {
  const kept = []
  const keep = (text) => `\0${kept.push(text) - 1}\0`
  return selector
    .replace(NAMES, (whole, mark, name) => {
      if (mark) {
        const plain = mark + name.replace(/\\([0-9a-f]{1,6})\s?|\\(.)/gi, (_, code, char) => char ?? String.fromCodePoint(Math.min(parseInt(code, 16), 0x10ffff)))
        return keep(JSON.stringify(names.get(plain) ?? plain))
      }
      return keep(names.get(whole) ?? whole.replaceAll("'", '"'))
    })
    .replace(/\s+/g, ' ')
    .replace(/ ?([>+~,()]) ?/g, '$1')
    .replace(/::(before|after|first-line|first-letter)/g, ':$1')
    .replace(/\0(\d+)\0/g, (_, i) => kept[i])
    .trim()
}

const sameRule = (dev, production, names, theirNames) => {
  const theirs = new Set(production.selectors.map((s) => canonical(s, theirNames)))
  return dev.important === production.important &&
    dev.selectors.some((s) => theirs.has(canonical(s, names)))
}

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
  const names = learnNames(pairs.map(([i, j]) => [before.tokens[i], target.tokens[j]]))

  const column = new Map(target.properties.map((name, i) => [name, i]))
  const wanted = (j, name) => target.strings[target.values[j][column.get(name)]]
  const differing = (snapshot, i, j) => snapshot.properties.filter((name, k) => column.has(name) &&
    comparable(snapshot.strings[snapshot.values[i][k]]) !== comparable(wanted(j, name)))

  const flips = new Map()
  // Parents come first and keep the production value, so a child that only inherits it stops differing.
  for (const [i, j] of pairs) {
    const changed = differing(before, i, j)
    if (!changed.length) continue
    const here = await dev.matched(i)
    const there = await production.matched(j)
    const ours = await declarations(dev, here)
    const theirs = await declarations(production, there)
    const suspects = []
    for (const name of changed) {
      const wins = winner(ours.get(name) ?? [], here.inlineStyle, name)
      const winsThere = winner(theirs.get(name) ?? [], there.inlineStyle, name)
      if (!wins || !winsThere) continue
      const loses = ours.get(name).findLast((d) => d.order < wins.order && d.rank === wins.rank && sameRule(d, winsThere, names))
      // The development winner has to be there in production too, and lose. A minifier drops it only when both
      // rules have one selector. If it is gone for any other reason, the order is not to blame.
      const present = loses && (sameRule(wins, loses, names, names) || theirs.get(name).some((d) => sameRule(wins, d, names)))
      if (present) suspects.push({ name, wins, loses, winsThere })
    }
    if (!suspects.length) continue

    // The proof: on the development page, let the losing rule win. The result has to be what production shows.
    const style = await dev.style(i)
    const now = await dev.force(i, [], suspects.map((s) => s.name))
    let proven = suspects
    while (proven.length) {
      const values = await dev.force(i, proven.map((s) => s.loses.written), proven.map((s) => s.name))
      const right = proven.filter((s, k) => comparable(values[k]) === comparable(wanted(j, s.name)))
      if (right.length === proven.length) break
      await dev.restore(i, style)
      proven = right
    }
    for (const { name, wins, loses, winsThere } of proven) {
      const flip = {
        property: name,
        development: { value: now[suspects.findIndex((s) => s.name === name)], selector: wins.selectors[0], declaration: `${wins.written.name}: ${wins.written.value}`, source: await dev.locate(wins.place) },
        production: { value: wanted(j, name), selector: loses.selectors[0], declaration: `${loses.written.name}: ${loses.written.value}`, source: await dev.locate(loses.place), servedFrom: await production.locate(winsThere.place) }
      }
      const key = JSON.stringify(flip)
      if (!flips.has(key)) flips.set(key, { ...flip, elements: [] })
      flips.get(key).elements.push(before.paths[i])
    }
  }

  const after = await dev.snapshot()
  const other = pairs.map(([i, j]) => ({ element: before.paths[i], properties: differing(after, i, j) })).filter((o) => o.properties.length)
  return { development: before.url, production: target.url, elements, flips: [...flips.values()], other }
}
