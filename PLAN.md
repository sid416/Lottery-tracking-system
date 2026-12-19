# Plan — Story 6: Day close

Ported ECC skills (tdd-workflow etc.), not ECC agents. Sample data only.
Money is integer cents everywhere. No Other Payouts, no Drop Amount
(Sid does not use them).

## Assumptions (explicit)

- **"Unresolved that day", defined exactly.** A book blocks closing date D
  iff it is *currently active*, was activated on or before D (a missing
  activation date is treated as must-account, never as an excuse), and has
  *no sale record in history dated D*. Consequences, each tested:
  - A zero-sale scan dated D resolves the book (a record exists).
  - A record from any earlier shift that day resolves it — the gate is
    across sessions, unlike story 5's session reminder.
  - Older records do not resolve D, and neither do future-dated records.
  - A book activated on D and still active is unresolved until counted;
    a zero-sale scan is the way to say "nothing sold".
  - A book activated *after* D was not on sale on D and does not block D
    (otherwise a book put out today would make yesterday unclosable
    forever). This is the one refinement of "currently active".
  - Inventory books never block. Completed books never block — completed
    that day (its final sale is in history and in the instant total) or
    completed earlier. There is no expired status yet (story 9); when it
    lands it must revisit this definition.
  - Unresolved books are listed by book key and block the close. There is
    no submit-anyway for a day close.
- **Fresh storage at close.** The click re-loads books, sales, closes, and
  the draft and recomputes everything; the screen's stale copy decides
  nothing. The warning confirmation is likewise re-checked against fresh
  data: if the warnings changed, the new ones must be confirmed.
- **Unsubmitted draft.** A draft dated D blocks closing D (its money is
  counted but not in history, so the instant total would be wrong). A
  draft dated another day does not block D: it cannot change D's records,
  and blocking on it would let a forgotten draft freeze every close. The
  draft is single-slot, so "a draft for D" is unambiguous.
- **Instant sales are derived, never typed:** the sum of sale records in
  history dated D (scans and completed final sales, including books since
  completed; duplicate entry IDs counted once). Snapshotted into the close
  record, with the ticket count, so reports (story 8) reconcile even if
  history is later repaired.
- **Typed amounts:** online sales, online cancels, online payouts, instant
  payouts. All required and explicit (the UI starts them at 0.00), parsed
  to integer cents by the shared parser in `games.ts` (zero allowed here,
  unlike a price). Negative, malformed, more than 2 decimals, empty, or
  implausibly large (> $1,000,000) amounts are rejected.
- **Daily net = instant sales + online sales − online cancels − online
  payouts − instant payouts.** Assumption stated plainly: cancels
  *subtract* (a cancelled online ticket is money handed back). If Sid's
  terminal report already nets cancels out of online sales, this formula
  double-subtracts and he must say so — flagged for review, not guessed
  silently.
- **Payouts/cancels exceeding sales are allowed but never silent.** A big
  winner can legitimately make the net negative, and cancels can exceed
  the day's online sales (tickets sold earlier). So neither is blocked:
  each produces a visible warning naming the amounts, and closing then
  requires a distinct second "Confirm close with warnings" click.
  Changing any input or the date withdraws the pending confirmation.
- **Future dates rejected.** A day that has not happened cannot close.
  "Today" is injectable in the domain for tests; the UI passes the local
  calendar date. Past dates may close (catching up is real).
- **Locked after close.** One close per date: a duplicate close is
  rejected in the domain, the repository keeps the first record for a
  date, and the UI shows the stored record with inputs disabled. Sales
  entry into a closed day is blocked too, at scan/count/complete time and
  again from fresh storage at Submit (a draft restored after another tab
  closed the day cannot commit). No unlock/edit path in this story;
  corrections to a closed day are a future story with an audit note, not
  a silent edit.
- **Repository** follows the established pattern: validated records only
  (real date, integer cents, non-negative amounts, net must equal the
  formula), first record per date, corrupt/dropped data backed up to a
  `.backup` key before any save can overwrite it, storage failure is a
  visible error.
- Register total stays **session-only**, unchanged (open question for Sid
  from story 4/5). The day-close instant total is a different number: the
  whole calendar day from history.

## Interfaces

- `src/close.ts`: `unresolvedBooks`, `instantTotal`, `dailyNetCents`,
  `closeWarnings`, `closeDay({books, sales, closes, draft, input, today,
  confirmed})` → `{close}` | `{errors}` | `{warnings}`, `isClosed`,
  `loadCloses` / `saveCloses` / `appendClose`
- `games.ts`: shared `parseAmountToCents` (zero allowed); `parsePriceToCents`
  keeps its positive-only contract on top of it
- `DayCloseView` at Alt+4; `SalesView` closed-day guard

## Steps

1. Tests first, confirmed RED: domain (unresolved definition case by case,
   derived instant total, net formula, rejects, warnings + confirmation,
   draft/future/duplicate, repository corrupt/dedupe), UI (unresolved list
   blocks, fresh-storage close, warning confirm step, locked day, sales
   into a closed day blocked at entry and at submit), one Playwright E2E
   `e2e/story6.spec.ts`.
2. Build minimal domain + views. No existing test, gate script, or CI edited.
3. Gates: typecheck, lint, unit + coverage, E2E. `npm audit` not run
   (known VM 403); coverage baseline file left untouched for parent.
4. Leave uncommitted; no LOG/BACKLOG checkoff until independent review.

## Review fixes (independent review, same story)

- **Close bound to displayed figures.** A click approves a full snapshot
  (date, typed amounts, instant cents/tickets, the day's records, unresolved
  keys, late/damaged completed books, closed dates), not warning text. If
  fresh storage differs — even a zero-sale resolve from another tab — nothing
  closes, the screen refreshes visibly, and the reviewed retry proceeds.
  Warning confirmation carries that exact snapshot. Closes are also re-loaded
  immediately before save; a change aborts. **Multi-tab atomicity deferred:**
  sequential tabs are covered by these fresh checks, but localStorage has no
  lock, so truly simultaneous saves are not claimed atomic.
- **Completed after D** is neither silent nor a permanent block: a warning
  naming the book and its final sale date, closed only by the explicit
  confirm. Completed on/before D (or with a D record) is resolved; a
  completed book with no single final sale in history blocks as damaged.
  This supersedes "completed books never block" above.
- **Sale date rules** (entry and fresh at Submit): no future sales, none
  before activation, none dated before that book's latest history record.
- **Corruption fails closed:** unparseable / wrong-shape / records-dropped
  closes, books, sales, or draft block day close and sales entry/submit with
  a visible damaged-data error; the sales screen never overwrites a damaged
  draft. Backups keep the first damaged raw in `.backup` and a later different
  one in `.backup.latest` instead of suppressing it.
- Channel warnings (instant payouts > instant sales; online payouts+cancels
  > online sales; negative net), invalid activation date is must-account,
  instant/net caps and safe integers ($1,000,000 named in the error), day
  history validated (unknown book, differing duplicate ID, overlapping
  positive ranges), amounts reset on date change, and no activation when
  today is closed. No `closedAt` timestamp added (optional; not needed yet).
- **Open question for Sid, unchanged:** online cancels still *subtract* in
  the net. If the terminal report's online sales figure is already net of
  cancels (gross vs net), this double-subtracts — he must confirm which
  figure his report prints before this is trusted.
