# Changelog

## 0.1.0 (27 December 2026)

First version.

- Finds declarations that win in development and lose in production only because of stylesheet order, and names both
  rules and files.
- Matches CSS Modules classes that have another name in each build, and selectors that a minifier rewrote.
- Proves each flip in the browser before it reports it.
- Finds flipped custom properties, such as design tokens on `:root`.
- Says "cannot tell" when a rule is missing, added or changed, instead of blaming the order.
  That exits with 2, unless `--allow-unclear` is given.
- Lists what was not checked, and warns when both addresses led to another page.
- `--json` for scripts. Exit codes 0, 2 and 20.
