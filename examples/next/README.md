# Next.js example

Two pages import the same two CSS Modules in opposite order. The production build puts both into one file, so one
of the pages has to lose.

```sh
npm install
npm run build
npm start -- -p 3001 &
npm run dev -- -p 3000 &
sleep 6
cascadeflip http://localhost:3000 http://localhost:3001 /two /three
kill %1 %2
```

For webpack instead of Turbopack, use `npm run build -- --webpack` and `npm run dev -- -p 3000 --webpack`.
