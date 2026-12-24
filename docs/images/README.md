# How the pictures were made

`tools/screenshots.js` runs the command, or opens the pages, and draws the result. Nothing is edited. The pictures
were made on macOS with Chromium's headless shell and the font Menlo.

First start the example, as in the main README, up to `sleep 3`. Then:

```sh
node tools/screenshots.js pages pages http://localhost:5173/two http://localhost:4173/two
node tools/screenshots.js text vite 'cascadeflip http://localhost:5173 http://localhost:4173 /two'
node tools/screenshots.js social 'cascadeflip http://localhost:5173 http://localhost:4173 /two'
```

For `next-*.png`, start the app as [examples/next](../../examples/next/README.md) says. Then, in `examples/next`:

```sh
node ../../tools/screenshots.js text next 'cascadeflip http://localhost:3000 http://localhost:3001 /two /three'
```
