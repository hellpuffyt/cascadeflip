# Contributing

A useful bug report has the output of `cascadeflip --json`, the bundler and its version, and the CSS of the two rules.
A small page that shows the problem is best.

```sh
npm install
npm test
npm run faults
```

- A change to what is reported needs a test in `test/cascade.test.js`. Most fit in one line of the `CASES` table.
- A new check needs its own mistake in `tools/faults.js`, so that nobody can remove it unnoticed.
- No runtime dependencies.
- It does not guess. If the browser does not confirm a flip, it is not reported as one.
