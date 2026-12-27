# Limits

**Navigation.** Every path is opened fresh. In a single-page app the stylesheets of earlier pages stay, so the
order can depend on the way a visitor took. cascadeflip does not follow links.

**States.** Pages are read as they load, without mouse or keyboard. `:hover`, `:focus` and `:active` rules do not
match then. Running transitions are finished and endless animations stopped before styles are read.

**Pairing.** Elements are paired by position: the third `li` of a list with the third `li`. Scripts, styles and the
overlays of Next.js and Vite are ignored. If one build renders one more `div` in a row, the later ones are
compared with the wrong partner. A wrong pair can hide a flip; it shows up under "another reason". If fewer than
half of the elements have a partner, cascadeflip stops with exit code 2.

**Random or changing content.** Dates, adverts and A/B tests can make the pages differ. Those differences are
counted as "another reason", or as "cannot tell" if an element has another state class. Harmless rewrites by a
minifier, such as `to right` written as `90deg` in a gradient, are counted as "another reason" too.

**"Another reason" exits with 0.** Some of these are ordering problems all the same:

- cascade layers that come in another order
- three rules, two of them with one selector
- a logical and a physical property, such as `margin-inline` against `margin-left`
- `all: unset` against a single property such as `color`

**Proven, but not by order.** The proof shows that the losing rule gives the production value, and that both rules stand
the other way round. Two rare edits look the same: the values of two rules were swapped, or a copy of the losing rule
moved to another media query. These are reported as flips. So is a third: production shows another state class that
the development CSS does not contain, and its rule also stands on the other side of the losing rule.

**Renamed classes.** A name is learned only if every pair of elements agrees on it. Names that appear in a
selector but on no element, as in `:not(.disabled)`, are compared literally. If the build renames them, the
answer is "cannot tell". So it is if a name is used in the stylesheets of both builds, but for different classes.

**Custom properties.** A flipped variable is reported only if it changes a computed style on the page.

**Three or more rules with one selector.** If several weaker rules have the selector that wins in production, only the
last of them is tried. If that is the wrong one, the flip is counted as "another reason".

**File names** come from the development page: from its source map, from Vite's `data-vite-dev-id`, or from the
comments webpack writes. Otherwise you get the address of the stylesheet. Vite and webpack do not say which line of
the original file a rule came from, so no line is given.

**The first address has to be the unminified one.** The losing rule is looked up there. A minifier can remove it.
If it merged two rules with one selector in production, only one is left, and the answer is "order or missing rule,
cannot tell".

**"Cannot tell" ends with exit code 2**, so that CI does not pass on an open question. A media query that differs
between the builds on purpose causes it too. `--allow-unclear` accepts all such findings on the pages of that run, not a
single one. They are still printed.

**Rules that come twice.** If production has one more copy of the winning rule than development, for example because two
files contain it, the answer is "order or added rule, cannot tell".

**Images and keyframes.** Image addresses (`url(...)`) are not compared, because builds rename the files. Two
`@keyframes` with one name are not compared at all. Font names that differ between
builds are counted as "another reason".

**Time.** `--timeout` limits each step, not the whole run, which takes longer on larger pages. On one Mac, 500 flipping
elements took 5 seconds and 2,000 took 12. The highest value is 2147483 seconds.

**Browser.** Chrome, Chromium and Edge only. Other browsers follow the same cascade rules, but were not tested.
Windows is not supported.
