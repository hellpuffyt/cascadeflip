# Changelog

## 0.1.0 (unreleased)

First version.

- Finds declarations that win in development and lose in production only because of stylesheet order, and names both
  rules and files.
- Matches CSS Modules classes that have another name in each build.
- Proves each flip in the browser before it reports it.
- `--json` for scripts. Exit codes 0, 2 and 20.
