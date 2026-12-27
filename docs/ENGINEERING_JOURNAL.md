# Engineering journal

Decisions, rejected approaches and evidence for version 0.1.0, 24 December 2026.

## 1. Is there room for this tool?

GitHub was searched with twelve sets of separate words (order, cascade, chunk, computed style and so on), and npm with
five. The nearest projects and what their READMEs say are in the main README. cssdiff is the closest. It pairs elements by
place in the document, as cascadeflip does, but runs no JavaScript. It was not run here, so whether it works on a
Next.js development server is an open question. The gap that remains: read a development server as a browser does, and
name the two rules whose order is the cause.

## 2. The riskiest assumption, tested before any tool code

Can rules be matched when the class names differ, and is the difference visible in a browser? A small app was
built with Vite 8.4.6 and Next.js 16.5.3. Read over Chrome's debugging protocol, the same button was:

| | Development | Production | Class in development | Class in production |
|---|---|---|---|---|
| Vite | blue | red | `_save_1bd4l_2` | `_save_1bd4l_2` |
| Next.js, Turbopack | blue | red | `two-module__oTwUYa__save` | `oTwUYa_save` |
| Next.js, webpack | blue | red | `two_save__SC9uq` | `two_save__SC9uq` |

The first Next.js version of the app did **not** flip. It did once a second page imported the same two files in the
opposite order. That page itself stays the same, so it became the control.

Turbopack renames classes, but their place in the `class` attribute stays. That is what cascadeflip uses. Patterns for each
bundler were rejected: projects can set their own naming scheme.

## 3. Proof instead of a guess

Comparing rules can only suggest that order is the cause. So the losing rule is applied on the development page,
and the browser has to compute exactly the production value.

## 4. Mistakes the tests found

- Shorthands with `var()` were missed. Chrome lists their longhands without values.
- Two files with the same selector were missed because of a shortcut.
- If production had lost a rule altogether, order was blamed. The winning rule now has to be there and lose. This came out
  only because `npm run faults` showed that no test noticed when a check was removed.
- Custom properties were ignored, so a flipped design token was called "another reason". Minifiers rewrite their text, so
  the proof looks at the elements that use them.
- The program stayed alive for a minute after its answer, because of a timer.
- With the full Chrome instead of the headless shell, helper processes kept the pipes open, and the program waited
  for ever. Now the whole process group is stopped.

An independent review of commit `fd0b61b` then found four cases where the order was blamed although something else had
changed: a winner moved into a layer, one of two rules with one selector removed, and a media or supports query that
stopped matching. The tool had looked only for the winner's selector in production, not at its strength or place. Both
rules must now be there, equally strong and in the opposite order. A missing, added or changed rule is "cannot tell".
The review also led to a time limit on every browser call, the "Not checked" line and the warning about redirects.

A second review, of commit `5a58de1`, found two serious mistakes:

- A real flip was missed, with exit code 0, when the minifier rewrote a selector: `[data-state="open"]` becomes
  `[data-state=open]`. Now the browser spells both. A test sends ten kinds of selectors through Vite's minifier. If
  production's winner is still unknown, the answer is "cannot tell", never silence.
- `badge-new` on one page and `badge-old` on the other was taken for a renamed class, and gave a false proof. A name that
  the other build's stylesheets use is no longer learned.

## 5. Exit codes

Node.js exits with 1 on a crash and with 0 if it runs out of work while a promise is still open. So 1 is never used, the
exit code starts as 2, and only a finished comparison changes it.

## 6. Results

25 December 2026, commit `9030eb5`, macOS 27.0.1 (arm64), Node.js 24.19.0, in a fresh clone.

The first run on Linux, in GitHub Actions, found one more mistake: Google Chrome puts its own folders in the temporary
folder and leaves them there when it is killed. They now go into the profile, which is deleted.

`npm test` with Chrome for Testing 159.0.8154.6 (headless shell):

```text
✔ finds exactly the known flips: same class names
✔ finds exactly the known flips: every class renamed
✔ html and body count too
✔ finds nothing when only the class names differ
✔ a changed value or a changed selector is not a flip
✔ one selector, two spellings
✔ another state of an element is not another name for its class
✔ design tokens on :root, written differently by the minifier
✔ order is not blamed for a missing rule, a new value or another layer order
✔ no proven flip when something besides the order changed
✔ exit codes: unclear alone is 2, or 0 if accepted, and a flip is always 20
✔ reads a page whose styles and content arrive late, by script
✔ agrees with a model on random stylesheets
✔ exit code 2: no arguments
✔ exit code 2: unknown option
✔ exit code 2: not an address
✔ exit code 2: another scheme
✔ exit code 2: a path that leaves the site
✔ exit code 2: bad viewport
✔ exit code 2: a timeout longer than a timer
✔ exit code 2: nobody listens
✔ exit code 2: HTTP 500
✔ exit code 2: HTTP 404
✔ exit code 2: empty page
✔ exit code 2: unrelated pages
✔ exit code 2: a page that never settles
✔ exit code 2: a script that never returns
✔ exit code 2: a browser that never answers
✔ exit code 2: no such browser
✔ exit code 2: a browser that quits
✔ exit code 2: a browser that crashes
✔ exit code 2 when the program itself is broken: a crash while loading
✔ exit code 2 when the program itself is broken: a syntax error
✔ exit code 2 when the program itself is broken: a rejected promise nobody waits for
✔ exit code 2 when the program itself is broken: an exception in a callback
✔ exit code 2 when the program itself is broken: work that never finishes
✔ a clean answer says what was not checked, and warns about a login page
✔ a page that hangs while it is compared
✔ --help and --version answer with 0
✔ does not wait for helpers that outlive the browser
✔ SIGINT stops the browser too
✔ SIGTERM stops the browser too
✔ SIGHUP stops the browser too
✔ stops soon after the answer and leaves no profile behind
✔ nothing a page chooses reaches the terminal raw
✔ a real Vite app: blue in development, red in production
✔ selectors that the minifier of Vite rewrites
ℹ tests 47
ℹ pass 47
ℹ fail 0
ℹ skipped 0
```

With the full Chrome for Testing 153.0.8010.12:

```text
ℹ tests 47
ℹ pass 47
ℹ fail 0
ℹ skipped 0
```

The faults with the headless shell, run in three parts:

```text
caught  specificity is ignored
caught  cascade layers are ignored
caught  the proof in the browser is skipped
caught  a missing rule counts as a flip
caught  the rank in production is ignored
caught  an added rule counts as a flip
caught  one selector, and the values are not compared
caught  cannot tell looks like all is well
caught  selectors are compared as they are written
caught  :is(.b) is not .b
10 of 10 faults caught
caught  a state class is taken for a rename
caught  an unknown selector passes in silence
caught  a timeout overflows
caught  a browser call has no time limit
caught  renamed classes are not learned
caught  the selector is not compared
caught  the first rule wins instead of the last
caught  var() in a shorthand is not expanded
caught  a variable that changes nothing counts
9 of 9 faults caught
caught  running transitions are read
caught  the page is read too early
caught  an error page counts as a page
caught  unrelated pages are compared
caught  terminal text is not escaped
caught  JSON is not escaped
caught  running out of work looks like success
caught  a crash uses the exit code for flips
caught  the browser profile is left behind
caught  helpers of the browser stay behind
10 of 10 faults caught
```

The steps in the README and in `examples/next` were followed in the same clone. Next.js 16.5.3 was built with Turbopack
and with webpack. Both showed the flip on `/two` and none on `/three`.

A page with 3,000 elements that all flip took 17 seconds on a busy machine. That was measured
before the changes that followed the reviews.

## 7. Licences

The program has no runtime dependencies. For the tests only, `npm install` fetches Vite 8.4.6 (MIT) and what it needs:
MIT, except lightningcss (MPL-2.0), detect-libc (Apache-2.0), source-map-js (BSD-3-Clause) and picocolors (ISC). The
Next.js example names next, react and react-dom (all MIT) and has no lock file. None of this code is in the repository.
The pictures were drawn with fonts that come with macOS (Menlo and the system font). No font file is included.
