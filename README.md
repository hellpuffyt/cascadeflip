# cascadeflip

Your button is blue in development and red in production, and nothing warned you.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/vite-dark.png">
  <img src="docs/images/vite-light.png" width="569" alt="cascadeflip compares localhost:5173/two with localhost:4173/two. background-color: rgb(0, 0, 255) to rgb(255, 0, 0) on body, div, main, button. Development: background #0000ff from button.module.css. Production: background-color #ff0000 from two.module.css. 1 order flip, exit code 20.">
</picture>

Two CSS rules of equal strength set the same property, so the later one wins. The production build put the
files in another order. cascadeflip opened both versions in a real browser and named the two rules. This is the
page it looked at, in development and in production:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/pages-dark.png">
  <img src="docs/images/pages-light.png" width="666" alt="The same page from two servers. On localhost:5173 the Save button is blue. On localhost:4173 it is red.">
</picture>

It has been a known problem for years, for example in
[Vite #3924](https://github.com/vitejs/vite/issues/3924) and
[Next.js #64921](https://github.com/vercel/next.js/issues/64921).

## Install

You need macOS or Linux, Node.js 22.12 or later, and Chrome, Chromium or Edge. cascadeflip has no other
dependencies and downloads no browser. The package is not on npm.

```sh
git clone https://github.com/hellpuffyt/cascadeflip.git
cd cascadeflip
npm install --global .
```

If the browser is in an unusual place, set `CHROME_PATH` or use `--chrome`.

## 60-second example

The repository has the small Vite app from the pictures. In the `cascadeflip` folder:

```sh
npm install
npx vite build examples/vite
npx vite examples/vite --port 5173 --strictPort &
npx vite preview examples/vite --port 4173 --strictPort &
sleep 3
cascadeflip http://localhost:5173 http://localhost:4173 /one /two
kill %1 %2
```

For your own app, start the development server and the production build, then give both addresses and the
paths to compare. Run it in your project's folder to get short file names. It works on Next.js too, where the
class names differ between the two builds:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/next-dark.png">
  <img src="docs/images/next-light.png" width="628" alt="cascadeflip on a Next.js app with two pages. On /two, background-color changes from blue, app/button.module.css line 1, to red, app/two/two.module.css line 2. On /three there is no order flip.">
</picture>

| Option | Meaning |
|---|---|
| `--json` | Print JSON, with every element concerned. See [docs/json.md](docs/json.md). |
| `--viewport WxH` | Window size. The default is 1280x800. Media queries depend on it. |
| `--wait MS` | How long a page must stay unchanged before it is read. The default is 500. Raise it if content arrives late. |
| `--timeout SECONDS` | How long a page may take to settle, and to answer each question after that. The default is 60. |
| `--allow-unclear` | Exit with 0 instead of 2 if the only findings are "cannot tell". |
| `--chrome PATH` | The browser to use. |

| Exit code | Meaning |
|---|---|
| 0 | No proven order flip on these pages. **This does not mean that the pages look the same.** They can still differ for "another reason", and the output lists what was not checked. |
| 20 | At least one order flip. |
| 2 | The question could not be answered: the only findings are "cannot tell", a page failed to load, the pages do not match, or cascadeflip broke. |

Node.js itself and many other tools exit with 1 when they crash, so cascadeflip never uses 1.

## How it works

1. It opens each page in a headless browser with an empty profile and waits until styles and elements stop changing.
2. It pairs the elements of the two pages by their place in the document, and compares every computed style.
3. CSS Modules can give a class another name in each build. Paired elements carry their classes in the same
   order, so cascadeflip learns the names from them. It knows no bundler's naming scheme. If the other build's
   stylesheets already use a name, the element is in another state, and nothing is learned.
   Minifiers also rewrite selectors, so the browser puts both into one spelling before they are compared.
4. For each difference it asks the browser which rules match. An order flip needs a development rule that
   loses to another of the same importance, layer and specificity. In production both must be there, again equally
   strong, in the opposite order.
5. **It then checks the claim.** On the development page it lets the losing rule win. The computed style must
   become exactly what production shows, or the flip is not reported. For a custom property such as `--text`,
   the elements that use it must move to their production styles.

Differences with any other cause are counted on a separate line. If a rule is missing from production, the order may
or may not be the cause: a minifier can merge two rules that have one selector, and a purger or a media query can
remove one. cascadeflip then prints "order or missing rule, cannot tell". It says the same of a rule that was added
or changed. For a selector that it cannot recognise it prints "order or rewritten selector, cannot tell". In these
cases it exits with 2, because it cannot say that all is well. If you know the reason, for example a media query that differs on purpose, accept these
with `--allow-unclear`. A proven flip still exits with 20.

## What it does not do

- **It sees one page load at a time.** If a style breaks only after a click leads from one page to another,
  because the first page's stylesheets stay, cascadeflip misses it. `:hover`, `:focus`, open menus and
  anything else that needs a click are not checked either.
- **It does not check `::before`, `::after`, shadow DOM, iframes or pages behind a login.** Two images or two `@keyframes`
  that changed places are not found either.
- **It needs the same markup in both builds.** Elements without a partner are skipped. The last line says how
  many were compared.
- **It does not report a changed order of cascade layers as a flip.** That and a changed value count as "another
  reason".
- **It cannot always give a line number.** Turbopack gives the line. Vite and webpack development servers give
  the file only.
- **It does not fix the order.** Usual ways out: import shared styles before page styles, use `@layer`, or make
  the rule that should win more specific.

[docs/limits.md](docs/limits.md) has the details.

## Comparison with neighbours

Based on their READMEs, read on 24 December 2026.

| Tool | What it does | Difference |
|---|---|---|
| [cssdiff](https://github.com/DorskFR/cssdiff) | Compares computed styles of two built or server-rendered sites, fast and without a browser | The better choice for comparing two builds in CI. It also checks `:hover`, `:focus` and `:active`, and several window sizes by default, which cascadeflip does not. It runs no JavaScript, so it cannot read a Vite development server. It may work on a server-rendered `next dev`; we did not try. It says what changed; we found nothing about naming rule order as the cause. |
| [vite-plugin-css-chunking](https://github.com/SyMind/vite-plugin-css-chunking) | Changes how Vite groups CSS and warns about conflicting import order | Prevents the problem. Vite only. By its own words it "cannot predict the full cascade". |
| [css-layer-lint](https://github.com/agentscope-ai-java/css-layer-lint) | Checks the order of cascade layers across a project | Layers only. Reads source files, not the page. |
| [frontend-promotion-guard](https://github.com/Reality-JH/frontend-promotion-guard) | Release gate with computed-style checks and screenshots | You list the styles to check. |

Screenshot tests also show that something changed, but not which rules are behind it.

## Tests

```sh
npm install
npm test
npm run faults
```

The tests build pages with known flips and compare the result with the list, once with the same class names
and once with every class renamed. Another test compares random stylesheets with a small model of the cascade. One
builds and serves a real Vite app. `npm run faults` puts 29 mistakes into the program, one at a time, and fails
if the tests miss one. The Next.js app in [examples/next](examples/next) was checked by hand on macOS with
version 16.5.3, built with Turbopack and with webpack. It is not part of the automatic tests.

So far the tests have run on macOS (Apple silicon) with Node.js 24.19 and Chrome for Testing 153 and 159. CI is set up
for Linux and macOS with Node.js 22.12 and 24.

## Licence

[MIT](LICENSE)
