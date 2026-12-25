// Puts one mistake at a time into a copy of the program. The tests have to notice every one of them.
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const FAULTS = [
  // [what goes wrong, file, right, wrong, test file, tests to run]
  ['specificity is ignored', 'src/compare.js', 's.text), specificity])', 's.text)])', 'cascade', 'not blamed'],
  ['cascade layers are ignored', 'src/compare.js', 'rule.layers?.map((l) => l.text)', 'null', 'cascade', 'not blamed'],
  ['the proof in the browser is skipped', 'src/compare.js', 'if (right.length === proven.length) break', 'break', 'cascade', 'not blamed'],
  ['a missing rule counts as a flip', 'src/compare.js', 'if (has < had)', 'if (false)', 'cascade', 'besides the order'],
  ['the rank in production is ignored', 'src/compare.js', 'd.rank === winsThere.rank', 'true', 'cascade', 'besides the order'],
  ['an added rule counts as a flip', 'src/compare.js', 'if (hasLoser > hadLoser)', 'if (false)', 'cascade', 'besides the order'],
  ['one selector, and the values are not compared', 'src/compare.js', 'twins: sameRule(wins, loses, names, names)', 'twins: false', 'cascade', 'besides the order'],
  ['cannot tell looks like all is well', 'src/cli.js', '? CANNOT_TELL : 0', '? 0 : 0', 'cascade', 'exit codes'],
  ['selectors are compared as they are written', 'src/page.js', 'sheet.cssRules[0]?.selectorText ?? selector', 'selector', 'vite', 'minifier'],
  ['*.a is not .a', 'src/compare.js', ".replace(/(?<!\\|)\\*(?=[\\0:])/g, '')", '', 'cascade', 'two spellings'],
  [':is(.b) is not .b', 'src/compare.js', ".replace(/:is\\(((?:\\0\\d+\\0)+)\\)/g, '$1')", '', 'vite', 'minifier'],
  ['tag case counts', 'src/compare.js', '    .toLowerCase()\n', '', 'cascade', 'two spellings'],
  ['a state class is taken for a rename', 'src/compare.js', ' && !used.has(right[i]) && !usedThere.has(name)', '', 'cascade', 'another state'],
  ['an unknown selector passes in silence', 'src/compare.js', 'if (weaker.length && !ours', 'if (false && !ours', 'cascade', 'changed selector'],
  ['a timeout overflows', 'src/cli.js', '> LONGEST', '> Infinity', 'cli', 'longer than a timer'],
  ['a browser call has no time limit', 'src/chrome.js', '}, limit)', '}, 1e9)', 'cli', 'never answers'],
  ['renamed classes are not learned', 'src/compare.js', 'if (left.length === right.length)', 'if (false)', 'cascade', 'every class renamed'],
  ['the selector is not compared', 'src/compare.js', 'dev.spelled.some((s) => theirs.has(canonical(s, names)))', 'true', 'cascade', 'another reason'],
  ['the first rule wins instead of the last', 'src/compare.js', 'return list.at(-1)', 'return list[0]', 'cascade', 'known flips: same'],
  ['var() in a shorthand is not expanded', 'src/compare.js', "p.value.includes('var(')", 'false', 'cascade', 'known flips: same'],
  ['a variable that changes nothing counts', 'src/compare.js', 'left.size < wrong.size', 'left.size <= wrong.size', 'cascade', 'design tokens'],
  ['running transitions are read', 'src/page.js', 'try { animation.finish() }', 'try { }', 'cascade', 'known flips: same'],
  ['the page is read too early', 'src/page.js', ' || loading.size) {', ') {', 'cascade', 'arrive late'],
  ['an error page counts as a page', 'src/page.js', 'if (status >= 400)', 'if (false)', 'cli', 'HTTP'],
  ['unrelated pages are compared', 'src/compare.js', 'pairs.length * 2 <', 'pairs.length * 0 >', 'cli', 'unrelated'],
  ['terminal text is not escaped', 'src/text.js', '(c) => `\\\\u{${hex(c)}}`', '(c) => c', 'cli', 'reaches the terminal'],
  ['JSON is not escaped', 'src/text.js', "c === '\\n' ? c :", 'true ? c :', 'cli', 'reaches the terminal'],
  ['running out of work looks like success', 'bin/cascadeflip.js', 'process.exitCode = 2\n', '', 'cli', 'never finishes'],
  ['a crash uses the exit code for flips', 'bin/cascadeflip.js', 'process.exit(2)', 'process.exit(20)', 'cli', 'exit code 2'],
  ['the browser profile is left behind', 'src/chrome.js', 'try { rmSync(profile', 'if (0) try { rmSync(profile', 'cli', 'profile'],
  ['helpers of the browser stay behind', 'src/chrome.js', 'process.kill(-child.pid', 'process.kill(child.pid', 'cli', 'helpers']
]

const root = fileURLToPath(new URL('..', import.meta.url))
const chosen = process.argv[2] ? FAULTS.filter(([name], i) => name.includes(process.argv[2]) || process.argv.slice(2).includes(String(i + 1))) : FAULTS
let missed = 0
for (const [name, file, right, wrong, tests, pattern] of chosen) {
  const copy = mkdtempSync(join(tmpdir(), 'cascadeflip-fault-'))
  try {
    for (const part of ['bin', 'src', 'test', 'package.json']) cpSync(join(root, part), join(copy, part), { recursive: true })
    symlinkSync(join(root, 'node_modules'), join(copy, 'node_modules'))
    const args = ['--test', `--test-name-pattern=${pattern}`, `test/${tests}.test.js`]
    const runTests = () => spawnSync(process.execPath, args, { cwd: copy, encoding: 'utf8' })
    const code = readFileSync(join(copy, file), 'utf8')
    if (code.split(right).length !== 2) throw new Error(`${name}: the line to break is not in ${file} exactly once`)
    const good = runTests()
    if (good.status !== 0 || /^ℹ pass 0$/m.test(good.stdout)) throw new Error(`${name}: the tests do not pass without the fault\n${good.stdout}`)
    writeFileSync(join(copy, file), code.replace(right, () => wrong))
    const caught = runTests().status !== 0
    if (!caught) missed++
    console.log(`${caught ? 'caught' : 'MISSED'}  ${name}`)
  } finally {
    rmSync(copy, { recursive: true, force: true })
  }
}
console.log(`${chosen.length - missed} of ${chosen.length} faults caught`)
process.exitCode = missed ? 1 : 0
