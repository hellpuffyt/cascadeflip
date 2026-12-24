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
- The program stayed alive for a minute after its answer, because of a timer.
- With the full Chrome instead of the headless shell, helper processes kept the pipes open, and the program waited
  for ever. Now the whole process group is stopped.

## 5. Exit codes

Node.js exits with 1 on a crash and with 0 if it runs out of work while a promise is still open. So 1 is never used, the
exit code starts as 2, and only a finished comparison changes it.
