# JSON output

`--json` prints one object. Exit codes are the same as without it. With exit code 2 there is JSON only if the pages could be compared.

| Field | Meaning |
|---|---|
| `viewport` | Window size, for example `1280x800`. |
| `notChecked` | What cascadeflip never looks at. |
| `pages[]` | One entry for each path. |
| `pages[].redirected` | `true` if both addresses led to another one, for example a login page. |
| `pages[].development`, `.production` | The addresses after any redirect. |
| `pages[].elements` | `development` and `production` count the elements on each page, `paired` those that were compared. |
| `pages[].flips[]` | One entry for each property and pair of rules. |
| `pages[].unclear[]` | Like `flips`, with a `reason`. The order may be the cause, but it is not proven. Without a flip, the exit code is 2, or 0 with `--allow-unclear`. |
| `pages[].other[]` | `element` and `properties` that still differ when flips and unclear differences are accounted for. |

Each flip has:

| Field | Meaning |
|---|---|
| `property` | The longhand property, for example `background-color`, or a custom property such as `--text`. |
| `elements` | CSS selectors for the elements, from the development page. |
| `development`, `production` | `value` is the computed value. `selector`, `declaration` and `source` describe the rule that wins there, as the development build names it. |
| `production.servedFrom` | Where the winning rule is in the production build: path, line and column. |

Characters that could control a terminal are written as `\uXXXX`. A JSON parser turns them back into the real
characters, so escape them again before you print them.
