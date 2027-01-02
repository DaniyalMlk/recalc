# Roadmap

The engine is built bottom-up: text becomes tokens, tokens become an AST, the AST
yields a dependency graph, and the graph drives evaluation. Each phase leaves the
tree green and the public API usable.

## Phase 1 — Formula grammar

- [x] Tokenizer covering numbers, strings, booleans, operators, references, ranges and error literals
- [x] Pratt parser producing a typed AST with correct precedence and associativity
- [x] Parse errors carry source offsets
- [x] Table-driven parser tests

## Phase 2 — Reference model

- [x] A1 notation encode/decode, including multi-letter columns
- [x] Absolute, relative and mixed anchors (`$A$1`, `A$1`, `$A1`)
- [x] Ranges, normalisation and iteration
- [x] Reference translation for fill-down / fill-across
- [x] Cell store with sparse addressing

## Phase 3 — Dependency graph and recalculation

- [x] Precedent extraction from the AST, including whole-range precedents
- [x] Dependency graph with reverse edges for dependents
- [x] Cycle detection reporting the participating cells
- [x] Topological ordering of the dirty set only
- [x] Incremental recalculation on cell edit

## Phase 4 — Evaluator and core functions

- [x] Value model with numbers, strings, booleans, blanks and typed errors
- [x] Coercion rules and error propagation matching spreadsheet semantics
- [x] Arithmetic, comparison, text-join and unary/postfix operators
- [x] Math, statistical, logical, text and lookup function packs
- [x] Argument arity and type validation with per-function signatures

## Phase 5 — Financial function pack

- [x] Time-value-of-money core: `PV`, `FV`, `PMT`, `NPER`, `RATE`
- [x] Discounted cash flow: `NPV`, `IRR`, `XNPV`, `XIRR`
- [x] Robust root-finding with bracketing fallback for `IRR` / `RATE`
- [x] Numerics validated against closed-form results and published worked examples
- [x] Interactive shell for entering and inspecting a sheet

## Phase 6 — Web interface

- [x] Virtualised grid with keyboard navigation and selection
- [x] Formula bar with reference highlighting
- [x] Live recalculation surfaced as the sheet is edited
- [x] Precedent / dependent inspection for the selected cell
- [x] Resizable columns backed by sparse axis metrics

## Phase 7 — Interchange and performance

- [x] CSV import and export, in the library, the shell and the grid
- [x] Named ranges, expanded into the dependency graph
- [x] Benchmark harness over large dependency chains
- [x] Recalculation profiling and hot-path tuning

## Phase 8 — Structural editing

- [x] Insert and delete rows and columns, with a count
- [x] Reference rewriting across the sheet, shifting what survives
- [x] Range adjustment for edits that land inside, above or across a range
- [x] `#REF!` for references whose target no longer exists
- [x] Named ranges adjusted alongside the formulas
- [x] Shell commands for structural edits

## Phase 9 — Fill, clipboard and history

- [x] Fill down and fill across, translating relative references
- [x] Copy a block and paste it anywhere, with the same translation
- [x] Clear a block in one operation
- [x] An edit journal with undo and redo
- [x] Shell commands for filling, copying and undoing

## Phase 10 — Editing in the grid

- [x] Row and column insertion and deletion from the headers
- [x] Fill and clipboard shortcuts on a selected block
- [x] Undo and redo wired to the keyboard
- [x] The toolbar reflects what the current selection can do

## Phase 11 — Number formats

- [x] Format code parser: sections, digit placeholders, literals, escapes, colours
- [x] Decimal rounding that matches what a spreadsheet shows, not what the float holds
- [x] Section selection by sign, with the negative branch owning its own sign
- [x] Grouping, percent and thousands scaling, scientific notation
- [x] `TEXT`, built on the same compiler as the cell display

## Phase 12 — Formats on the sheet

- [x] A format applied to a cell or a block, stored beside the values
- [x] Formats follow structural edits, fills and pastes
- [x] Formatting recorded in the edit journal, so undo reaches it
- [x] Shell commands to apply, inspect and clear a format
- [x] Format menu in the grid, previewing each choice on the selected value
- [x] CSV export of the sheet as it is shown, alongside values and formulas

## Phase 13 — What-if analysis

- [x] Evaluate the sheet under temporary overrides, restoring it afterwards and journalling nothing
- [x] Answer from the graph whether a result depends on an input at all
- [x] A scale-aware root finder: secant, expanding bracket, bisection
- [x] Goal seek, refusing the malformed cases before iterating and saying which one
- [x] One-way and two-way sensitivity tables, written into the sheet or printed
- [x] `.goalseek` and `.table` in the shell, with a compact axis syntax

## Phase 14 — Scenarios

- [x] A named set of assumptions, stored as inputs rather than values
- [x] Capture the current contents of a set of cells as a scenario
- [x] Apply a scenario as one undoable edit
- [x] Report the formulas an apply would overwrite, before it writes
- [x] Scenarios follow rows and columns through a structural edit
- [x] A summary across every scenario, marking the results that actually move
- [x] `.scenario`, `.scenarios`, `.apply`, `.unscenario` and `.summary` in the shell

## Phase 15 — What-if in the grid

- [x] A second sidebar panel, switched by tabs, keeping its state across selection changes
- [x] Goal seek from the grid, prefilled from the selection, solving without applying by default
- [x] A refusal about the graph shown as an answer rather than as an error
- [x] Sensitivity tables rendered in the panel, or written into the sheet
- [x] Scenarios captured from the selection, applied, and summarised side by side
- [x] Scenarios moved with the sheet by structural edits made from the grid
- [x] Panel view logic separated from the DOM and tested that way

## Phase 16 — Dates and day-count conventions

- [x] Serial date core on the 1900 system, phantom leap day included, with civil conversion both ways
- [x] Component and arithmetic functions: `YEAR` … `SECOND`, `WEEKDAY`, `WEEKNUM`, `EDATE`, `EOMONTH`, `DAYS`, `DAYS360`, `DATEDIF`
- [x] The five day-count bases behind `YEARFRAC`, validated against the published 30/360 table
- [x] `XNPV` and `XIRR` discounting through the shared day-count module
- [x] Working-day functions with a holiday list: `NETWORKDAYS`, `WORKDAY`
- [x] `TODAY` and `NOW` on a clock the host can replace
- [x] Date, time and elapsed codes in the format compiler and renderer
- [x] Date and duration presets in the grid's format menu and the shell's help

## Phase 17 — Amortisation

- [x] `IPMT` and `PPMT` in closed form, so a period costs the same wherever it sits in the term
- [x] `CUMIPMT` and `CUMPRINC` over a span, validated against the published worked examples
- [x] `ISPMT` for a loan whose principal is repaid in equal slices
- [x] A schedule builder whose closing balance lands exactly on zero, or on a balloon
- [x] `.amortise` in the shell, reading a rate the way a term sheet quotes it
- [x] The schedule laid into the sheet as well as printed

## Phase 18 — Bond analytics

- [x] Coupon schedules generated backwards from maturity, each date derived from maturity rather than stepped
- [x] `COUPPCD`, `COUPNCD`, `COUPNUM`, `COUPDAYBS`, `COUPDAYS`, `COUPDAYSNC`, with the period split exactly
- [x] `PRICE` and `YIELD`, inverses of each other, with the separate rule for the final coupon period
- [x] `ACCRINT` and `ACCRINTM`
- [x] `DURATION` and `MDURATION`, checked against the price move they predict
- [x] Every published worked example reproduced in the test suite

## Phase 19 — Array values and spilling

- [x] A matrix value with a shape, kept out of `Value` so storage and formats stay scalar
- [x] An array argument beside scalar and range, so every existing function accepts one unchanged
- [x] Elementwise broadcasting for the operators, a length of one stretching and anything else refused
- [x] Spilling: the anchor keeps the formula, the rest of the block is derived and unjournalled
- [x] `#SPILL!` naming the cell in the way, writing nothing, and retried when the way is cleared
- [x] Re-seeding on a changed footprint, since a block's size is not an edge in the graph
- [x] `SEQUENCE`, `TRANSPOSE`, `TOROW`, `TOCOL` and the shape functions
- [x] `.spill` in the shell, and a block outlined in the grid with its origin named

## Phase 20 — Linear algebra and regression

- [x] LU with partial pivoting behind the determinant, the inverse and the solve
- [x] A pivot tested against a tolerance that scales with the matrix, not against zero
- [x] Householder QR behind the fit, so the design matrix is never squared
- [x] Standard errors read off `R` inverse rather than by inverting `X` transpose `X`
- [x] `MMULT`, `MINVERSE`, `MDETERM`, `MUNIT`, `MSOLVE`
- [x] `LINEST`, coefficients alone and the full five-row statistics block
- [x] `TREND` and `FORECAST` over the same fit, in both orientations and through zero
- [x] `SLOPE`, `INTERCEPT`, `RSQ`, `PEARSON`, `CORREL`, `COVARIANCE.P`, `COVARIANCE.S`, `STEYX`
- [x] Every figure of the published multiple-regression example reproduced
- [x] `.regress` in the shell, laid out as a summary with a t statistic per term

## Phase 21 — Distributions and inference

- [x] Log-gamma, the error functions, and the two regularised incomplete integrals behind every family
- [x] Each integral by whichever expansion converges where the argument lies, with an iteration cap that scales rather than truncating silently
- [x] Right tails and right-tailed inverses computed as tails, never as one minus the other side
- [x] The complement passed in where the caller already knows it exactly, rather than recovered by subtraction
- [x] Normal, Student's t, chi-squared, F, gamma, beta, lognormal, exponential and Weibull
- [x] Binomial, Poisson, hypergeometric and negative binomial, over exact identities rather than summation
- [x] The spreadsheet functions under their dotted names, with per-family domain checks
- [x] Hypothesis tests: `T.TEST`, `F.TEST`, `CHISQ.TEST`, `Z.TEST`
- [x] Confidence intervals: `CONFIDENCE.NORM` and `CONFIDENCE.T`
- [x] A p-value beside every coefficient in the regression summary, and a significance for the F
- [x] `.ttest` in the shell, naming the three tests rather than numbering them

## Phase 22 — Installable, and tested somewhere other than a laptop

- [x] Published under `recalc-formula`, since `recalc` on npm is an unrelated
      package. The repository, the command line and the import surface keep
      their own name; only the distribution name moves, and the README says so
      rather than leaving somebody to install the wrong thing.
- [x] `repository` set and matching this repository exactly, which npm trusted
      publishing compares against the publishing workflow and refuses the
      publish without
- [x] `exports`, `engines`, `publishConfig`, `bugs`, `homepage` and `author`
- [x] `prepack` wired to the build, so packing cannot ship a stale `dist`
- [x] Source maps off in the published build: `files` is `["dist"]`, so every
      map that shipped pointed at a `src/` path the tarball does not contain.
      198 files and 1.2 MB down to 133 and 743 KB.
- [x] Tests over what `npm pack` would ship, which is the one thing a suite
      that imports from `../src` cannot see, each verified against the defect
      it exists for
- [x] Continuous integration across the Node range `engines` claims, the web
      demo built separately since it has its own bundler, and the tarball
      installed into a bare project and evaluated from there
- [x] A tag-driven release that refuses a tag disagreeing with the manifest and
      holds `id-token: write` and nothing else, so no credential is stored
- [x] The count of cells an edit evaluates reported by the workbook rather than
      computed and discarded, and checked against the dependency graph that
      predicts it
- [x] An evidence table of what was checked and against what, in counts rather
      than durations, recomputed by a gate CI runs and pinned to the document
      in both directions
- [ ] The trusted publisher registered on npm for `recalc-formula`. Until then
      the workflow is committed and no tag is pushed.

## Phase 23 — The end-of-month rule in a coupon schedule

- [x] Maturity as the only thing that decides the rule: on its month's last
      day the whole schedule is pulled to month ends, anywhere else the day of
      the month is kept and clamped
- [x] The asymmetry that made this a defect rather than an omission — clamping
      the 31st into a short month lands on that month's end, so a bond
      maturing 31 August was already scheduled on month ends while one
      maturing 30 September was not
- [x] The convention stated where the schedule is generated, including that
      `YEARFRAC` basis 0 already assumes it when it makes 28 February to
      31 August a clean 180 days
- [x] A reference from outside this package, since a schedule built on the
      wrong rule closes its periods and counts its coupons perfectly well
- [x] Each block of that reference walking a maturity through a month end and
      out the other side, so the rule's boundary is pinned and not only its
      interior
- [x] Both halves of what moved: a wrong previous coupon is invisible on the
      two 30/360 bases, which map a 31st to a 30th, and a wrong next coupon is
      invisible on every basis but actual/actual, which is the only one that
      measures the period it is in
- [x] Five ways of reintroducing it confirmed to fail, the one-day-too-wide
      rule caught only by the neighbour rows
- [x] A row on the front page, as a count of cases rather than a tolerance

## Phase 24 — An accrual summed over quasi-coupon periods

- [x] A quasi-coupon schedule anchored on the first-interest date, from the
      same generator a priced bond's schedule uses, so the end-of-month rule
      reaches the stub period too
- [x] Spans that tile the accrual exactly — no gap, no overlap — which is what
      makes summing them a day count rather than an approximation of one
- [x] `ACCRINT` taking the first-interest date it previously read, validated
      and discarded, with a comment saying it could not matter
- [x] The size of that: moving the date over one accrual spans 16.576 to
      16.758 on actual/actual, 1.1% of the figure, nothing else changed
- [x] Which bases this moves, measured rather than assumed. The front page had
      both halves wrong
- [x] Actual/360, actual/365 and 30/360 European telescoping back to one span,
      asserted as an integer identity on the day counts and a residue below
      1e-15 on the accrual
- [x] Actual/actual as the only basis that measures the period it is in, at
      −0.82% to +2.53% of the single span
- [x] 30/360 US moving for an unrelated reason — its day count is not a
      property of the stretch alone — in 188 of 6,540 cases, by −4 to +1 days
- [x] The eighth argument, saying whether a settlement past the first interest
      date accrues from issue or from that date, and agreeing with itself
      anywhere at or before it
- [x] Six ways of reintroducing the defect confirmed to fail, two of them
      caught by a single test apiece
- [x] A row on the front page carrying both halves, since the agreement alone
      would be vacuous
## Phase 25 — Sorting, filtering and deduplicating a table

- [x] `SORT` over a block's own line, either orientation, either direction
- [x] `SORTBY` over vectors outside the block, with as many keys as given and
      a later one speaking only where every earlier one ties
- [x] `FILTER` keeping the lines a parallel vector of conditions selects, and
      refusing a condition it cannot read rather than dropping the line
- [x] `UNIQUE` by whole line, with the option of keeping only what appears once
- [x] All four written once over a list of lines and run on the rows or on the
      transpose, so the second orientation costs a transpose and not a second
      implementation
- [x] Stability as this function's guarantee rather than the host's: the
      original position is the final tiebreaker, so the comparison never
      relies on what the runtime does with equal elements
- [x] Order and equality taken from `compareValues`, the same comparison `<`
      and `=` are built on, rather than a second notion living beside it
- [x] The consequence of that inheritance faced rather than papered over: the
      sheet's equality is not transitive, a blank equalling both `0` and the
      empty string while those two differ, so the distinct lines are found by
      comparison and the answer depends on the order they arrive in
- [x] `#CALC!` for a block with no lines, since there is no cell to anchor one
      and a blank would be a wrong answer rather than no answer
- [x] `FILTER`'s third argument overriding it, and `IFERROR` catching it
- [x] Both new errors kept out of the lexer's literals, the way `#SPILL!` is
- [x] Reachable from the shell as they stand — `.fns` lists them and `.spill`
      reports the block — so no new command was needed

## Phase 26 — The exponential pair

- [x] `LOGEST` reporting the multipliers of `y = b · m₁^x₁ · m₂^x₂ · …`, over
      one predictor or several
- [x] `GROWTH` evaluating the curve at the points given or at new ones, with
      `TREND`'s reading of `new_x` shared rather than copied
- [x] Both as the linear pair with a transform either side rather than a second
      fitting routine, which makes them exact identities against `LINEST` and
      `TREND` on the logged outcome rather than second opinions
- [x] `const` FALSE giving exactly 1, since the constraint is that the
      log-space intercept is zero
- [x] The statistics block below its first row left as the log fit's, with the
      standard errors named as the errors on the exponents — and the test
      asserting they are *not* their own exponentials, so the agreement is a
      statement rather than a coincidence
- [x] A non-positive outcome refused rather than dropped
- [x] What the fit minimises measured rather than described: against a
      golden-section search for the exponential with the smallest squared
      error in `y`, the fitted curve is 12.7 times worse on that criterion on
      a series spanning two orders of magnitude, and the absolute optimum is
      38.8 times worse on squared error in the log
- [x] The other half of that figure, so it reads in proportion: under a spread
      of 2 the two criteria pick curves within 1% of each other, and at a
      spread of 7 within 8%
- [x] An exactly exponential series as the control, where a ratio of errors
      would be meaningless and both are bounded instead
- [x] Five ways of getting the transform wrong confirmed to fail, including
      exponentiating the standard errors with the coefficients — caught by one
      test, which is the one that says which space they live in

## Phase 27 — A fit to the rank, rather than a refusal

- [x] The factorisation reporting which columns form a basis rather than one
      flag saying that some column did not, with the triangle built over that
      basis so a dropped column leaves no zero pivot
- [x] Which column goes settled by the order it was written in, since "the
      dependent column" is not a property of a column: in a total and its two
      parts each is a combination of the other two
- [x] A fit over the basis, the columns outside it carrying the zero they
      contribute and `#N/A` where a standard error would be
- [x] The identity that says dropping was right: adding a dependent column
      leaves the residuals and the residual sum of squares bit for bit
      unchanged, because a projection does not depend on how its space is
      spanned
- [x] Degrees of freedom from the rank, through `LINEST`, the single-variable
      statistics and the shell summary alike
- [x] The size of getting that wrong: errors taken against the column count
      are too large by the square root of the ratio of the counts, 11.8% on an
      eight-observation fit losing one of four columns, in the direction that
      looks conservative
- [x] The F's numerator taking the slopes actually fitted, for the same reason
- [x] The tolerance measured rather than asserted: the crossover sits at about
      2.7e-13 in a matrix of units and about 2.7e-7 in the same matrix scaled
      by a million, so six orders of magnitude move it by six to within about
      a tenth of a per cent — bounded from both sides
- [x] A scalar multiple called dependent at any scale, a column of zeros
      dropped, a column repeated three times leaving one
- [x] The refusal that remains: too few observations is not something a basis
      can rescue
- [x] `.regress` printing the rank only where a column was dropped, which is
      the one case where the degrees of freedom cannot be read off the
      predictor count
- [x] Six ways of getting it wrong confirmed to fail, two caught by a single
      test apiece; a seventh attempt was a no-op and had to be rewritten
      before it tested anything

## Phase 28 — An argument written as nothing

- [x] A node for an omitted argument, produced where the parser used to fail,
      and only inside an argument list — `=,` and `1+,2` are still not
      formulas
- [x] Evaluating to a blank rather than to a zero or an empty string, so every
      function that already reads a blank argument handles an omitted one
      without being told this exists
- [x] The claim stated as an identity rather than a list of cases: sixteen
      pairs where one formula writes a gap and the other references an empty
      cell, agreeing in value and in display
- [x] The pairs asserted to produce more than four distinct answers, since a
      list that all returned the same thing would pass vacuously
- [x] The three comparisons that separate a blank from a zero and from an
      empty string, which is the same non-transitive triple a blank cell
      produces, reached through a formula
- [x] The distinction between coercing a blank and skipping one: `IF` reads a
      blank condition as false, `AND` and `OR` ignore a blank, as they already
      do over a range with empty cells
- [x] A gap distinguished from an absence where the function's default is not
      the blank's coercion — `VLOOKUP`'s fourth argument defaults to TRUE, so
      writing the gap asks for the exact match that leaving it out does not
- [x] Arity still counting the gaps: `IF(,,,)` passes four and is refused
- [x] `F()` still no arguments, distinguishable from `F(,)` passing two blanks
- [x] Printing nothing back where nothing was written, and the reparse stable,
      which is what an editor needs
- [x] Five ways of getting it wrong confirmed to fail, including a gap that
      evaluates to a zero and a printer that writes one

## Phase 29 — A site, with the engine on it

- [x] A generator in `docs/` that renders the page from the evidence gate and
      the function registry, so no figure on the page was typed by hand
- [x] The web demo published alongside it rather than built by CI and thrown
      away, importing the engine from source so the grid on the page is the
      library
- [x] The demo's own palette inherited unchanged, so the page and the thing it
      is about read as one piece of work
- [x] A test that fails in both directions — a row the gate produces and the
      page omits, and a figure the page quotes that the gate does not produce —
      and that counts the table's rows rather than checking its header
- [x] The function count asserted against the registry, which caught the front
      page claiming 158 where there are 205
- [x] Links checked as relative, since a project site is served from a subpath
      and an absolute one resolves to the account root
- [x] The page's admission that its own install line does not work yet pinned
      by a test, so removing it needs the tag to exist
- [x] A workflow publishing from the default branch only, running the
      agreement tests before the upload rather than after
- [x] Looked at rather than assumed: loaded at three widths in a browser,
      screenshotted and read, which is how the footer's broken measure, the
      demo frame's border and an unreadable table at phone width were found

## Phase 30 — Fraction format codes

- [x] A best rational approximation under a bounded denominator, as a
      continued-fraction expansion with the semiconvergents considered, so the
      result is the closest fraction in range and not merely a close one
- [x] The exhaustive scan that answers the same question kept as the test's
      reference rather than as the engine's answer, since a format is
      re-applied on every repaint
- [x] Agreement with that scan on the pair and not only on the error, over
      5,213 value-and-bound combinations plus a set of irrationals, which
      makes the tie rule part of the claim
- [x] Both shapes compiled: a bounded denominator written as digit positions
      and a fixed one written as a literal, with `0` resolved by the rest of
      its run rather than by itself
- [x] The numerator taken as the unbroken run of positions before the bar, so
      `??/??` is improper and `# ??/??` is not
- [x] A lone slash left as a separator, which is what keeps a date a date
- [x] The numerator padded left and the denominator padded right, so the bar
      holds one column down a sheet — asserted against a column of values, and
      separately asserted to move when the whole part widens
- [x] Carrying into the whole part, and omitted for an improper code
- [x] A numerator that rounds away dropping the fraction but keeping its width
- [x] The rendered text parsed back and compared with the approximation it
      should carry, over 753 values, which covers the layout and the
      arithmetic in one assertion
- [x] Twenty-four ways of getting it wrong confirmed to fail, including the
      two alignments swapped, a carry applied to an improper code, and a lone
      slash read as a fraction bar

## Phase 31 — The date and the clock agreeing on which day it is

- [x] A section showing a clock rounds the serial once and reads the calendar
      fields off the same value, so the two halves of a timestamp cannot name
      days twenty-four hours apart
- [x] A section with no clock field left truncating, since an instant late on
      the 4th is on the 4th and rounding would move every afternoon
- [x] The existing convention preserved exactly: the rounding is still to the
      second and coarser fields are still truncated from it
- [x] Duration codes and the meridiem marker counted as clock fields, each
      with the assertion that distinguishes it from being left out
- [x] The rollover exercised at a month end, a year end, a leap day and the
      day before one, with the weekday name that goes with them
- [x] A property reading the rendered timestamp back and requiring it within
      half a second of the serial, over 903 instants across three midnights —
      the defect missed by 86,399 of them
- [x] A first version of that sweep stepping 1.37s at a time, which walked
      over the half-second window it was about; the stride is 0.137s
- [x] An existing assertion corrected rather than deleted: it was named for
      the fields agreeing and pinned them disagreeing
- [x] Seven ways of getting it wrong confirmed to fail, after two that were
      verified to be no-op substitutions were dropped rather than counted

## Phase 32 — Week numbering, both rules

- [x] `isoWeekOf` returning the ISO 8601 week with the year that week belongs
      to, since a week number alone is ambiguous at exactly the boundary where
      it is most likely to be read
- [x] `isoWeeksInYear` derived from the year's own shape rather than looked up
- [x] `ISOWEEKNUM` on the sheet, and `WEEKNUM` accepting return types 11
      through 17 and 21 alongside the 1 and 2 it had
- [x] Type 21 answered by the date module rather than by the arithmetic beside
      it, because it is a different rule and not a parameter of the same one
- [x] Checked against the platform calendar, which shares none of the serial
      arithmetic, the epoch or the phantom leap day: 2,548 dates over 196
      years, weighted at the boundaries, with a midsummer control
- [x] Every week of a long year numbered once in order, which a rule that
      drifts a day mid-year would fail while passing every boundary check
- [x] A year starting on each of the seven weekdays covered, and every year's
      length checked against its own shape over those 196 years
- [x] The contrast asserted rather than assumed: 1 January is week 1 under
      every simple type and is not under ISO, and the types disagree with each
      other on a date chosen so that they do
- [x] The README's stale-count guard fixed: it held the function count as a
      literal, so adding a function made the guard the stale thing

## Phase 33 — Sub-second precision

- [x] `ss.0`, `ss.00`, `ss.000` and the duration form `[s].00` compiled, read
      beside the seconds field rather than by the `.` branch, since in a date
      section only a seconds run in front of a point makes it a point
- [x] The serial rounded once at the precision the section shows, so the same
      instant rounds up at one precision and down at another and the date
      follows whichever way the clock went
- [x] Every field derived from one count of sub-second units, with the whole
      seconds floored out of it rather than taken from the clock splitter,
      which would round a remainder up into the seconds field
- [x] A limit of three digits, measured: the representation step at the
      furthest date is 4.0e-5 seconds, under a tenth of the smallest unit
      allowed and over a tenth of the next one down
- [x] A fourth digit refused with the offset of the first character it will
      not take, rather than printing the float's noise
- [x] A bare point left for the main loop, which is what keeps a second point
      in the same section refused instead of quietly swallowed
- [x] The whole-second behaviour unchanged where no digits are written
- [x] The rendered clock read back and required within half of its own last
      place of the instant, at all four precisions over 1,204 values
- [x] Eleven ways of getting it wrong confirmed to fail

## Phase 34 — A schedule for an annuity due

- [x] `type: 1` tabulated rather than refused, with the columns read in the
      order the payment happens: `opening` is the balance carried into this
      payment and `interest` is what accrued over the previous period on it
- [x] The single invariant kept — each row's closing is the next row's
      opening — which is what the refusal was protecting
- [x] Period 1 carrying no interest, asserted rather than assumed, and
      contrasted against the ordinary schedule which does charge it there
- [x] The closing balance in advance taken as opening plus principal, since
      the closed form gives the balance at the end of a period and the next
      row opens before that period's interest
- [x] `.amortise ... in advance` in the shell, spelled in words and readable
      beside a balloon or a target in either order
- [x] Every row's split checked against `IPMT` and `PPMT` at `type: 1`, so
      the table and the per-period functions cannot drift apart
- [x] The payment checked as the ordinary payment discounted one period,
      which is the closed-form statement of paying sooner for less
- [x] Three tolerances measured rather than chosen, each asserted non-zero so
      it cannot pass by catching nothing
- [x] One assertion marked as the tautology it is, and run over the ordinary
      schedule where it has content
- [x] The two principal columns found to be rotations of each other, pinned
      on the interior rows, since nothing in the code says so

## Phase 35 — A dot means what its section says it means

- [x] A `.` in a section laying out calendar fields read as a separator, so
      `d.m.yyyy` renders `4.3.2026` instead of being refused for holding two
      decimal points, and `d.m` prints its separator instead of dropping it
- [x] Settled once the section has been read rather than when the character is
      reached, which is the deferral the group separators already go through:
      `0.0` and `d.m` have the same shape and only the section tells them apart
- [x] No limit on how many a date section carries, and the sub-second reading
      of `ss.00` untouched — including both in one section
- [x] A numeric section still holding one point, refused at the offset of the
      second, and a section mixing calendar fields with digit positions still
      refused at the offset of the field
- [x] The same order-dependence found and fixed at the fraction bar: the checks
      sat where they could only see what preceded them, so `?/? 0.0` was
      accepted and printed 3.75 as `15/4 00`, and `# ?/?.0` printed it as
      `3 3/40` — a reading a reader cannot catch
- [x] Both refusals now reported at the offset of whichever of the two was
      written second, unchanged for the order that was already refused
- [x] The dot form checked against the slash form rather than against typed
      strings, over five shapes and eight dates, and the rendered fields
      checked against what the serial module says the date is
- [x] Ten ways of getting it wrong confirmed to fail

## Phase 36 — A schedule for a loan whose rate changes partway

- [x] `steppedSchedule(terms, steps)`, a step being a rate and the period it
      runs from, with the payment re-amortised at each one over the periods
      remaining to the original maturity — the payment moves, the term does not
- [x] Rows inside a segment computed from the closed form, as a single-rate
      schedule's are, so only the boundaries chain and the residue is bounded
      by the number of resets rather than the number of periods
- [x] A schedule with no steps equal to the single-rate builder's to the last
      bit, through the segment path rather than by delegating to it
- [x] Steps that all name the rate the loan already had equal to it within
      1.892e-10 on a 200,000 loan over five boundaries, which is 9.5e-16 of
      the principal and does not grow with the number of boundaries
- [x] The residue asserted non-zero as well as small, so the tolerance cannot
      pass by catching nothing
- [x] Each row's interest exactly its own opening times its own rate, each
      closing the next opening, and the last closing exactly the balloon
- [x] The payment level inside a segment and asserted to differ across one,
      which an implementation that never recomputed it would otherwise satisfy
- [x] What a step costs measured rather than assumed: half the term at each of
      two rates is 6.0% under the average of the two flat loans one way round
      and 5.5% over it the other, and the two orders are 27,978 apart on a
      200,000 loan
- [x] The mechanism behind that asserted too, since it is easy to get
      backwards — the high-rate-first loan has the larger payment and still
      amortises more slowly, because more of each payment is interest
- [x] `.amortise ... then <rate> from <period>` in the shell, repeatable,
      readable on either side of a balloon or a target, and inheriting the
      loan's own divisor when the reset omits one
- [x] A rate column in the printed table and in the block laid into the sheet,
      only once there is more than one rate to put in it, with the single-rate
      output unchanged down to the 42 cells it writes
- [x] Payments in advance with a step refused, with the reason rather than a
      bare refusal, and the reason written into the gap list
- [x] An evidence row pairing the agreement with the divergence, so a builder
      that ignored which rate came first would fail it
- [x] Fourteen ways of getting it wrong confirmed to fail

## Phase 37 — A power curve, and what a transformed fit reports

- [x] `power`, `logarithmic` and `exponential` beside `linear`, so the four
      classic curve families are all reachable — one transform parameter
      rather than four fitting routines, since the least squares never changes
- [x] An exact power law recovered in both parameters to twelve places, and a
      product of two powers in all three
- [x] The fit checked against another module, `SLOPE` and `INTERCEPT` over
      `LN` of the same two columns, which a transform applied to the wrong
      side does not survive
- [x] Coefficients returned in the curve's own form: the `b` of `y = b x^m`
      rather than the `ln b` the table carries, and the exponents of a power
      curve distinguished from the bases of an exponential
- [x] A scale of exactly one, not nearly one, when the fit is sent through
      zero — no intercept in log space is `ln b = 0`
- [x] Both R-squareds reported, each labelled with the space it belongs to,
      since every statistic in the table belongs to the fit in that space
- [x] The two pulled apart on a power law with one point at 45% of where it
      belongs: 0.994928 on `ln y` against 0.588149 on the data, which is the
      figure a trendline prints against the figure describing the curve
- [x] The figure on the data left negative rather than clamped, because a
      curve can be worse than the mean and that is the case worth seeing
- [x] The log-log fit shown not to be the least-squares curve in `y`: a
      coordinate search on a halving step, started from the log-log answer,
      finds a residual 10.8% smaller, with both bounds asserted
- [x] Every value with no logarithm refused and named, on whichever side the
      model takes a log of, rather than dropped
- [x] `as <curve>` readable on either side of `through zero`, and an unknown
      curve name answered with the four it knows
- [x] Fifteen ways of getting it wrong confirmed to fail

## Phase 38 — Which column the fit did without

- [x] The basis carried out of `leastSquares` rather than thrown away — it was
      already computed, used to place the coefficients, and then reduced to
      its own length as the rank
- [x] Each term saying whether it counted, read from the basis rather than
      inferred from a zero coefficient, since a predictor can honestly measure
      zero
- [x] The dropped columns named on the summary and under the statistics in
      `.regress`, with the row marked and its standard error, t and p shown as
      dashes rather than as figures
- [x] A dropped column distinguished from one measured at exactly nothing,
      with the second built rather than hoped for: a predictor orthogonal to
      the intercept and to the other column, whose coefficient is a bitwise
      zero while the column counted
- [x] That pair found by breaking the gate — a version reading `counted` off a
      non-zero coefficient passed the suite until the orthogonal case was
      written
- [x] The ordering claim asserted both ways round: the second of a dependent
      pair goes whichever order they are written in, the coefficient kept
      differs by exactly the factor between the columns, and the residual sum
      of squares, the R-squared and the degrees of freedom are equal rather
      than close
- [x] The intercept confirmed never to be the column dropped, over four shapes
      of dependence, which is what makes the line always name a predictor —
      and the branch written for the other case removed as unreachable
- [x] The dropped count asserted to agree with the shortfall in rank, so the
      line cannot be printed with nothing on it
- [x] `LINEST` left alone, its five-row block having nowhere to put this, and
      the gap list line rewritten to say so
- [x] Twelve ways of getting it wrong confirmed to fail

## Phase 39 — The known-gaps list defends itself

- [x] Every bullet of the README's gap list paired with a check that it is
      still a gap, so closing one breaks the gate and the line has to come out
      deliberately rather than be left behind
- [x] Written because three lines were stale at once: one self-contradictory
      about a dot in a date code, one true in only one of two orders, and one
      saying the rank was as close as the surface got to naming a dropped
      column
- [x] Five failure modes — a bullet with no entry, an entry with no bullet,
      the list growing or shrinking on both sides at once, a bullet reduced to
      its lead, and a check that no longer holds
- [x] Behavioural checks where a gap is a behaviour: the blank result, the
      sheet-qualified reference the parser stops at, the fraction and point in
      both orders, the step with payments in advance, the display-mode CSV
      that does not read back, the typed date that stays text
- [x] Name checks parsed rather than grepped, since the comments discuss
      implicit intersection and column formats at the points where the engine
      does without them and a grep would read those as the feature arriving
- [x] Two of the first checks found too wide and narrowed: one matched
      `isSingleValue`, the evaluator's test for the shape of a value, and one
      matched `rateIndex`, an argument position in the bond functions
- [x] The inventory asserted before any name check runs, since every "nothing
      is named X" passes over an empty one, and a missing declaration proving
      nothing rather than satisfying a check by its absence
- [x] Four bullets rewritten after the gate found them thin, `Only one sheet`
      among them, and the exemption list that would have spared them removed
- [x] Ten ways of getting it wrong confirmed to fail, bar one: loosening the
      pinned count alone changes nothing, because the pairing already catches
      a one-sided edit — what the count catches is a line added to both places
      at once, which is checked separately

## Phase 40 — Options that only ever get their default

- [x] A gate parsing the source for the optional properties of every exported
      interface, requiring of each that something outside the declaring file
      chooses it, or that the declaring file produces it and something outside
      reads it
- [x] The two arms rather than a classification, after a first draft deciding
      input from output by "appears as a parameter type" misfiled four result
      shapes that are passed to renderers
- [x] The rule extracted as a predicate and driven by a map built for it, since
      a rule the source happens not to exercise is untested, including the two
      ways each arm can be weakened
- [x] The survey asserted before the rule runs, because "nothing is unused"
      passes over an empty survey
- [x] The one thing it found: the rate solver's iteration cap bounded Newton's
      loop and nothing else, bisection having 200 written into it as a literal
- [x] A cap of five measured at 251 evaluations against the default's 19, for
      an answer 350 times further from the root, because tightening it did not
      shorten the search but replaced it
- [x] Bisection bounded by the cap, and returning no root rather than the
      midpoint of an interval it never finished narrowing
- [x] A budget that is not a positive whole number refused without evaluating
      anything, where 0, -3 and 2.5 each used to spend 262 evaluations
- [x] The default proved unchanged, and the worst bracket the scan can produce
      measured at 49 halvings against the 200 it is given
- [x] Nine ways of getting it wrong confirmed to fail

## Phase 41 — The window means the window

- [x] Every point the bracketing grid considers checked against both ends,
      where each half used to be checked against the end it was nearer and zero
      went in unconditionally
- [x] The three leaks that left: a positive point below `lower`, a negative one
      above `upper`, and a zero outside either
- [x] A window containing one of two roots measured returning the other one,
      so the caller was given a wrong root rather than no root
- [x] Newton started only from a guess inside the window, having checked every
      step it took against the bounds but not the point it set off from
- [x] An empty or inverted window answered without searching, where an
      inverted one used to sort its ends and search between them
- [x] A root sitting exactly on the lower bound found, where a sign change at
      zero is not a change and the first grid point was only ever a bracket end
- [x] The invariant asserted over every ordered pair of twelve bounds against
      five guesses, counting both the roots found and the windows refused,
      since a search that narrowed until it found nothing would satisfy the
      outside-the-window half on its own
- [x] The default window proved unchanged, including the two bisection budget
      thresholds of 26 and 49 halvings
- [x] Eight ways of getting it wrong confirmed to fail

## Phase 42 — A document format, so a model can be put somewhere

- [x] JSON holding inputs rather than values, so the formulas survive a round
      trip where CSV left only the values of one rectangle
- [x] Formats carried separately, because they belong to cells rather than to
      contents and sit on empty ones
- [x] Both kinds of name carried apart, a reference name keeping the text it
      was defined with and a value name its value, since a value name's
      display target is `String(value)` and cannot tell `true` from `"true"`
      or render an error as anything but `[object Object]`
- [x] Scenarios carried, which is the gap the README named
- [x] A version, and a refusal rather than a half-read sheet when it is one the
      reader does not know
- [x] Spilled cells not written, so a block comes back as a consequence of its
      anchor and not as literals with a spill underneath them
- [x] Keys in a fixed order and cells sorted by position, so the same sheet
      always writes the same bytes however it was typed
- [x] Every malformed field refused by name and position, with the shapes that
      are values asserted to be accepted so the refusals cannot be too eager
- [x] A hundred generated sheets round-tripped, the generator asserting it
      generated formulas at all
- [x] `.save` and `.open` at the prompt, `.open` replacing the session rather
      than reading into it, and `.reset` becoming the same operation with
      nothing to put there
- [x] The opened sheet's history starting at the document, so undo cannot walk
      back through the act of opening a file
- [x] The gaps gate found to have let a name search stand in for a behaviour —
      the serialisation check looked for a member of `ScenarioSet` and the
      feature arrived as a module — and its rule narrowed accordingly
- [x] A browser-source search for the word `document` found matching
      `document.createElement` six times, and anchored to the module's exports

## Phase 43 — The two constants nobody had ever chosen

- [x] The option gate extended to the optional and defaulted parameters of
      exported functions, the same claim in a different syntax, and positional
      because reaching the third parameter means passing the second
- [x] The one function it found: `charsForWidth(pixels, charWidth = 7.55,
      padding = 16)`, where nothing had ever passed either argument
- [x] Both measured against the page they serve — the stylesheet says
      `0 7px`, so 14 and not 16, and Chromium measures 7.5015625 at the
      stylesheet's `12.5px`, so 7.5 and not 7.55
- [x] Both wrong in the same direction and compounding, so the count was low
      for 172 of the 361 column widths between 40 and 400 pixels and never
      high
- [x] The default column width of 104 pixels found to be exactly twelve
      characters plus the real padding, where the function returned eleven,
      and `237560.62069063215` shown as `237560.6207` in a column with the
      room for `237560.62069`
- [x] The padding tied to the stylesheet by a test that parses it, since a
      layout constant written down twice with nothing comparing them is how
      this happened
- [x] The advance measured off the page instead, because it is a font metric
      no stylesheet can give and the grid's stack runs at 0.6 of the font size
      except Consolas at 0.55 — which is also what makes the parameters get
      chosen from outside the module
- [x] A measurement that cannot be a character width falling back, zero being
      a failure for an advance and an answer for a padding
- [x] Eleven ways of getting it wrong confirmed to fail, two of them found by
      the sweep rather than written for it: a body reading its own constant
      instead of the argument, and a fallback no test could reach

## Phase 44 — What a document carries that CSV does not

- [x] An evidence row for the document format, the table having had none for
      the only way the engine can write a model down
- [x] The row made a check rather than an identity by counting the other
      column: a round trip proves nothing on its own, since "it came back"
      holds of a format that writes nothing and reads an empty sheet
- [x] CSV given its best showing — formulas mode, read back with formulas on —
      where the ten formulas survive and the nine formats, the name and the two
      scenarios do not
- [x] Every figure computed rather than written, and both sides asserted, since
      a model with no formulas and no formats would survive both formats and
      say nothing about either
- [x] The option gate extended to the methods of exported classes, the last of
      the three syntaxes the same claim is written in
- [x] Private methods left out, a parameter nobody outside the class can reach
      being a shape rather than an offer
- [x] Nine such parameters found over `Workbook` and `Selection`, every one
      already passed from somewhere, so the extension finds nothing — which is
      reported rather than dressed up
- [x] Six ways of getting it wrong confirmed to fail

## Phase 45 — The tarball holds only what the sources build

- [x] `build` starts from an empty `dist`, since `tsc` writes what it emits
      and removes nothing it has stopped emitting
- [x] A module written by hand into `dist/engine/` confirmed to reach
      `npm pack` under the old script, `prepack` rebuilding first
      notwithstanding
- [x] The packaging test asserting that every shipped `.js` and `.d.ts` has a
      source file, rather than asserting the wording of the build script
- [x] Confirmed to fail on the old script with a stale file in place and to
      pass on the new one, which also removes the file

## Phase 46 — A model built in the browser can be put somewhere

- [x] One replace step for the browser, `replaceSheet`, emptying and refilling
      the workbook and scenario set the app and the what-if panel share, since
      neither can be swapped for a new one the way the shell swaps its session
- [x] Clear sheet and Load example routed through it, both having left the
      previous sheet's scenarios in place; reproduced in a browser first, where
      a scenario captured over the example survived both
- [x] Save, writing the same bytes as `.save`, named after the sheet's title
- [x] Open, from a file picker or a dropped `.json`, reading the whole file
      before touching the sheet so that a refused one leaves it as it was
- [x] Saved, cleared, opened and saved again in Chromium: the second document
      byte-identical to the first, a later-version document refused with its
      reason on the status line, a dropped `.csv` still imported
- [x] The known-gaps line rewritten to what remains — history, clipboard and
      column widths — after its old check, a search for three names, passed
      with the browser able to do both things it said it could not
- [x] Four ways of getting the replace step wrong, and two of closing the new
      gap, confirmed to fail

## Phase 47 — Every type a public signature mentions can be named

- [x] Five types found that root exports mention and the root does not
      export: `LoanTerms`, `SolveOptions`, `CallResult`, `Matrix`, and
      `BaseFunction`, which two exported interfaces extend and which was not
      exported from its own module either
- [x] All five exported, and a consumer installing the packed tarball
      confirmed to typecheck code naming them, where the same code against
      the previous tarball failed five times
- [x] A gate walking each root export's declaration — signatures, fields,
      aliases, annotations, `extends` and `implements` — and not bodies,
      initialisers or private members
- [x] The rule chosen over "every module export reaches the root", which
      would report a hundred and seventy-six helpers that are exported only so
      a sibling module can import them
- [x] The probe's twenty-four rules tested against source written for each,
      which found its own branch for an arrow function's signature
      unreachable behind the branch for a variable

## Phase 48 — The date module at the package root

- [x] `src/date` re-exported from the root. It never had been, so serial
      numbers, ISO weeks, the day-count bases and coupon schedules — 37 values
      — could be reached only by a deep import, which `exports` blocks, and
      the README's ISO-week example imported two of them and could not run
- [x] Every name a README or front-page example imports from the package
      checked against its exports
- [x] Every directory under `src/` re-exported by the root or named as
      internal, with the internal list checked the other way as well.
      Phase 47's rule could not see this: a whole directory missing is
      indistinguishable, name by name, from the helpers that rule rightly
      leaves out
- [x] The ISO-week example run from the root, each figure pinned to the line
      that prints it

## Phase 49 — What the first minute tells a reader

- [x] A git install builds the package: `prepare` replaces `prepack`, because
      npm runs `prepare` and not `prepack` for a git dependency, and
      `npm install github:DaniyalMlk/recalc` had been installing a package
      with no `dist` in it
- [x] The install lines in the README and on the front page give a command
      that works today, read against phase 22's open release item so that
      they fail in both directions and turn over when it is ticked
- [x] The front page's first example run from the package root, which found
      `lastRecalculated` quoted as 4 where the edit evaluates 5 — the edited
      cell and its four dependents

## Phase 50 — A name's cells outlined while its formula is edited

- [x] `highlightFormula` takes a name lookup, and a name bound to a cell or a
      range becomes a highlighted reference carrying the name it came through.
      A constant name, a word that names nothing and a name written as a call
      are left as they were
- [x] The palette slot keyed on the cells rather than the spelling, so
      `Revenue` and the `B2:B13` it names share a colour, as `$A$1` and `A1`
      already did
- [x] The app looks names up at each keystroke, so a name defined, redefined
      or removed changes the outline at once; in the formula bar a resolved
      name keeps its underline and takes its block's colour
- [x] The known-gaps line taken out. Its check searched the precedents module
      for `resolveName`, and stayed green with the feature built in the
      highlighter, so it would have kept the line

## Phase 51 — A name box

- [x] What text typed into the box asks for, decided in a module with no DOM:
      an address goes there, an existing name goes to its cells, a new name
      names the selection, and anything else is refused with a reason —
      the book's own for an invalid name, and the sheet's last cell for an
      address past the edge
- [x] An existing name typed into the box goes to it and never moves it,
      since otherwise every jump to a name from elsewhere would redefine it
- [x] The box shows a block's name when the selection is exactly that
      block, and is not overwritten while it has focus
- [x] Naming is one undoable step, and the name is usable in a formula at once
- [x] The known-gaps survey walks `web/src` as well as `src`. The line this
      phase closes was checked by a name search over `src` alone, and stayed
      green with the box built; the survey now asserts an interface name, so
      it cannot quietly stop reading the interface again

## Phase 52 — Column widths in a document

- [x] `columns` written by column letter in column order, and only when a
      column has been resized, so a sheet nobody resized writes the bytes it
      did before — checked against the previous writer's output, not assumed.
      No version change, since a reader that predates the key loses a layout
      and none of the model
- [x] The reader refuses a width that is not a positive number and a key that
      is not a column or not spelled as a writer spells one, by position
- [x] Save and Open in the browser carry them; a column a document does not
      list returns to the default
- [x] The shell keeps the widths of a document it opened and writes them back
      on `.save`, so an edit at the prompt does not cost a layout made in the
      browser; another `.open` or a `.reset` drops them
- [x] The known-gaps line rewritten to what a document still does not keep.
      Its check had round-tripped an unresized sheet and passed with widths
      carried; it now sets a width and requires it back

## Phase 53 — What is beside the sheet follows undo

- [x] Each journal entry numbered, and `Workbook.undoId` / `redoId` name the
      entry the next undo or redo acts on. Labels repeat and depths are
      reused; the number is never handed out twice, not even after the
      history is cleared
- [x] `StructuralHistory` captures what is beside the sheet before and after a
      structural edit, files it under that number, and restores it on undo
      and redo — exact for a delete, where the opposite insert could not bring
      back an assumption the delete dropped. Nothing is filed for an edit the
      book did not record
- [x] The shell and the browser both go through it. An undone inserted row
      had left a scenario two rows down, and applying it wrote the price into
      the cost cell
- [x] Column widths move with inserted and deleted columns, checked against
      the engine's own `adjustCoord` at every position on a ten-column axis,
      and follow undo and redo with the scenarios

## Phase 54 — `@` picks one value out of a block

- [x] `@` lexes as an operator and parses as a prefix between a sign and `:`,
      so `@A1:A3` applies to the whole range, `@A1:A3*2` multiplies the value
      picked and `-@A1:A3` negates it. Between two operands it is refused
- [x] Against a range or a named range it reads the row and column the
      formula sits in, and an axis one cell long needs no match. A miss is
      `#VALUE!` naming the axis, never the nearest cell; against a computed
      block it reads the top-left value. The workbook tells the evaluator
      which cell it is computing, and a formula evaluated outside a cell says
      it has nothing to match against
- [x] It prints back, fills down with its range translated, follows inserted
      rows, becomes `@#REF!` when its range is deleted, and is highlighted as
      an operator in the browser's formula bar
- [x] An unmarked range in a single-value position is `#VALUE!` exactly as
      before, and arithmetic on one still spills. The known-gaps line is
      rewritten to that, and its check now runs a sheet rather than searching
      for a name, which `@` would have satisfied whatever the unmarked case did

## Phase 55 — Cutting blocks down and joining them up

- [x] `TAKE` and `DROP` from either end, a negative count from the end and an
      omitted one meaning every line. A count past the edge of `TAKE` keeps
      everything; zero rows taken, or every row dropped, is `#CALC!` saying
      how much of how much
- [x] `CHOOSEROWS` and `CHOOSECOLS` by index, negative from the end, repeats
      allowed, indexes given as values or as a block. An index of zero or past
      the edge is `#VALUE!` naming it
- [x] `VSTACK`, `HSTACK`, `EXPAND`, `WRAPROWS` and `WRAPCOLS`, padding with
      `#N/A` where pieces of different sizes meet, or with a chosen value. A
      block given as padding is refused rather than read as the `#VALUE!` it
      collapses to; a wrap refuses a block, which has no one order to be read in
- [x] Errors inside the data stay where they were in every one of them. `TAKE`
      and `DROP` stack back into the block they came from at every split, and
      a wrap undone by `TOCOL` gives the line back
- [x] The README's function count is checked. The page computes its own from
      the registry, so the gate could only ever pass there, while the README's
      copy, wrapped across a line, stayed at 206 through nine new functions
      with every test green
- [x] The whole-lines gap rewritten: part of a row is reached by narrowing
      first. Its check now runs that narrowing as well as searching for the
      in-place sort the line still says is missing

## Phase 56 — XLOOKUP and XMATCH

- [x] `XLOOKUP` and `XMATCH` with the four match modes — exact by default,
      next smaller, next larger and wildcard — and the four search modes:
      from the start, from the end, and halving an ascending or descending
      line. A miss is `#N/A` or the answer given for one
- [x] The searched line and the returned block are separate, so a hit can
      return to the left of the search or return a whole row, which spills.
      A block of lookup values gives a block of answers
- [x] A blank entry is never matched by a value, and a near match lands only
      on the target's kind, both stated as departures from the older lookups.
      Wildcards escape with `~` and read a regular expression's own
      characters as text
- [x] Halving stops at the start of a run of equal values, as a scan from the
      start does. A sweep of 336 comparisons between the two found the near
      matches stopping at the end of the run before that was fixed, and its
      count is the figure the README quotes
- [x] Unknown modes, a block as the search line, a returned block of the wrong
      length and a wildcard asked to halve are each `#VALUE!` saying which

## Phase 57 — Schedules whose rate resets off an index

- [x] `indexedSchedule` builds a loan from index fixings, a margin and the
      number of periods between resets. The fixings become rate steps and the
      stepped builder lays the loan out, so an indexed loan and the same loan
      written out by hand agree row for row
- [x] A reset that leaves the all-in rate where it was is not a step, so a
      schedule's segments count rate changes rather than resets
- [x] A floor acts on the index and a cap on the all-in rate, as each is
      written on a loan. A floor and margin above the cap is refused, saying
      by how much
- [x] A curve too short for the term is refused, naming how many fixings were
      needed; fixings past the last reset are not read, so one curve prices
      loans of several terms. Payments in advance are refused whatever the
      curve does
- [x] Checked against a period-by-period walk that re-prices the payment at
      each reset and knows nothing about steps, over five curves with a floor
      and a cap, and the README's figures are recomputed by a test
- [x] The known-gaps line about writing rate steps out by hand is narrowed to
      what is left: no lookback between a fixing and its period, and no cap on
      a single adjustment

## Phase 58 — The shell reads an index off the sheet

- [x] `.amortise 500000 at B2:B6 + 2.25%/12 every 12 over 60` reads annual
      fixings from a row or a column and divides them, the margin, the floor
      and the cap by the payments a year, as the loan's own rate is divided
- [x] A blank, text, a logical or an error among the fixings is refused by
      cell, since a blank in a curve is a missing fixing rather than a zero.
      A block of more than one row and column is refused, having no single
      order to read
- [x] `floor` and `cap` go anywhere after the term; on a fixed rate they are
      refused, and an index does not combine with written `then` steps
- [x] A range longer than the term is read as far as the term goes and the
      schedule says how many fixings that was. Changing a fixing in the sheet
      and running the line again prices the loan on the new curve
- [x] The README's transcript is replayed through the shell by a test and
      compared line for line

## Phase 59 — The indexed schedule in the evidence table

- [x] A twelfth row: a 360-month floating loan on a seeded index that is
      floored 97 times and capped 13, against a period-by-period walk that
      re-prices the payment at each reset and knows nothing about steps,
      agreeing below 1e-14 of the principal
- [x] The same row reports that reading the floor on the all-in rate instead
      charges 12% less interest on that curve, and it fails unless the floor
      and the cap each bind somewhere, since a curve that never reaches them
      cannot tell where they sit
- [x] Moving the floor in the library onto the all-in rate fails the row; the
      walk and the seeded curve are tested on their own, including that the
      two floor readings agree exactly on a curve that never reaches the floor

## Phase 60 — A cap on each adjustment of an indexed rate

- [x] `adjustmentCap` bounds how far the all-in rate may move at one reset,
      up or down, measured from the rate charged before it. Measuring from
      the uncapped rate would release a held-back move at the next reset; on
      the README's curve it would drop 0.90 points in one year under a cap of
      half a point, and a test computes that reading to show it
- [x] Applied after the floor and the lifetime cap, which it cannot then
      breach, since both ends of the clamp already satisfy them; five curves
      check that every rate charged stays inside all three bounds
- [x] `adjust 1%` in the shell clause, divided by the payments a year as the
      other rates are. The walks in the tests and in the evidence script
      apply the cap on their own, and are shown to fail when they ignore it
- [x] The known-gaps line narrowed again: no lookback, and one cap for every
      adjustment where many adjustable-rate mortgages allow a larger first one

## Phase 61 — A hybrid indexed loan

- [x] `firstReset` names the period the first reset takes effect from, so a
      loan can hold its opening rate longer than any later one: a 5/1 paid
      monthly is `firstReset: 61, every: 12`. Left out, it is `1 + every`,
      and over every term to ten years and every interval to fifteen the
      fixings read and the steps taken are exactly what they were
- [x] `firstAdjustmentCap` caps the first reset on its own, with
      `adjustmentCap` for the rest, as caps quoted 5/2/5 do; given alone it
      caps only the first reset
- [x] `every 12 from 61` and `first-adjust 5%` in the shell clause; a first
      reset that is not a whole period after the first is refused by name,
      and a short range names the first reset in the count it asks for
- [x] The period-by-period walk learns both and agrees on five hybrid curves;
      moving a reset off its period, reading the first cap as the periodic
      one, or counting fixings the old way each fails
- [x] The known-gaps line narrowed to a lookback and an opening rate that is
      not a fixing, and the README's hybrid figures pinned to their paragraph
