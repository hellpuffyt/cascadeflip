// Control, format (bidi, zero-width), line-separator, private and unassigned characters, and lone surrogates.
const UNSAFE = /[\p{C}\u2028\u2029]/gu

const hex = (c) => c.codePointAt(0).toString(16)

/** Page text on its way to a terminal: one line, nothing invisible. */
export const safe = (value) => String(value).replace(UNSAFE, (c) => `\\u{${hex(c)}}`)

/** JSON that is still valid JSON, and just as harmless when printed. */
export const safeJson = (value) => JSON.stringify(value, null, 2).replace(UNSAFE, (c) =>
  c === '\n' ? c : [...Array(c.length).keys()].map((i) => `\\u${c.charCodeAt(i).toString(16).padStart(4, '0')}`).join(''))
