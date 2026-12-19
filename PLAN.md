# Plan — Story 5: Unscanned reminder

Ported ECC skills (tdd-workflow etc.), not ECC agents. Sample data only.
Money is integer cents everywhere.

## Assumptions (explicit)

- **Session scope, not calendar-day scope.** "Unscanned" = an active book
  with no entry in the current counting session, via the existing
  `unscannedBooks(books, entries)` seam from story 4. A book counted in an
  earlier shift today therefore shows up again this session; a zero-sale
  scan counts as counted (an entry exists). Inventory and completed books
  never appear. This matches how sessions/shifts already work and errs
  toward recounting rather than silently skipping.
- **Session submit vs day close are different gates.** The backlog line
  "Day cannot close with unscanned books unresolved" belongs to story 6
  (day close), which must define "unresolved that day" across sessions
  (sale records carry dates) and block on it. A story 5 shift/session
  submit is weaker by design: it requires explicit acknowledgement of the
  unscanned books, but does not forbid submitting a partial shift count.
  Nothing in story 5 locks or closes a day.
- **Explicit choice, and an existing-test conflict.** The first-choice
  design was two-step: Submit with unscanned books shows the reminder and
  a distinct second "Submit anyway" click. That cannot coexist with the
  story 4 UI test (`src/SalesView.test.tsx`, not to be edited), which seeds
  2 active books, scans 1, clicks the single Submit button once, and
  expects the sale committed. Any extra click, checkbox, or disabled
  button breaks it; story 4's E2E is fine (only one active book, scanned).
  Compatible design, adopted here: the unscanned list is always visible
  in Sales entry whenever active books are uncounted (Evaluate Entries
  style), each row offers count-or-complete, and when the session has
  entries but unscanned books remain the submit button itself is labelled
  `Submit anyway — N unscanned`. Clicking it is the explicit
  acknowledgement — the books and the count are on screen, in the button
  text, never silent. With everything resolved it returns to plain
  `Submit`. If Sid/parent want a true two-step confirmation, the story 4
  test has to be updated by its owner first; flagged for review, not
  worked around silently.
- **Completed is a session entry, committed atomically on Submit — not
  immediate.** Marking completed adds a `kind: 'completed'` entry to the
  draft session: final sale `last/currentTicket -> ticketsPerBook`,
  `sold = ticketsPerBook - last`, price snapshotted in integer cents,
  same entry-ID pattern as story 4 (`${sessionId}:${game}-${serial}`).
  Why not immediate: the money, the book's status/location, and the rest
  of the session then commit (or fail) together through the one Submit
  path that already re-checks staleness, price, and date validity; the
  entry is visible in the table and register total, removable and
  correctable before submit, and survives reload/view switch in the
  existing draft. Consequences: the slot is freed on Submit, not on
  marking; a marked book is still `active` in storage until then.
- **One entry per book per session still holds.** Marking completed after
  scanning the same book replaces the scan entry with the completed entry
  measured from the book's stored last ticket (never scan + remainder
  double-counted); scanning after marking likewise replaces it (a
  correction before submit). In the UI the reminder only lists uncounted
  books, so this is a domain safety property.
- **Idempotency.** Re-marking in the same session rewrites the same entry
  ID; `appendSales` dedupes IDs, so a retried submit never double-counts
  money; after commit the book is `completed`, so marking it again in a
  later session is rejected as not active.
- **Rejected, never guessed:** unknown book, inventory/completed book,
  missing game, unreal date, and `last >= ticketsPerBook` (zero remaining
  or impossible for an active book — nothing to sell, no money invented;
  such a book is a data problem to surface, cf. story 9 undo/expire).
  No threshold on how much may remain: a book last counted at 0 and now
  sold out records the whole book. Story 7 (whole-book sale) stays a
  separate action/record later; this story does not pre-build it.
- **Backward compatibility.** `SaleEntry.kind?: 'scan' | 'completed'`;
  stored story 4 entries have no `kind` and load unchanged (= scan). New
  scans write `kind: 'scan'`. The stored-entry validator accepts only
  those kinds and requires a completed entry to sell at least 1 ticket;
  `sold = current - last` and `amount = sold x price` checks unchanged.
- **Commit effects.** A completed entry sets `status: 'completed'`,
  `currentTicket = ticketsPerBook`, and removes `location`, so the slot
  is reusable by activation. Submit's stale check also re-verifies the
  game (price, and book size vs the entry) so a game edited between
  marking and submit cannot commit a wrong final sale.
- Register total stays **session-only** (completed entries included in
  the session total); the session-vs-day question from story 4 remains
  open for Sid.

## Interfaces

- `markCompleted(books, games, entries, key, date, sessionId?)` — same
  `Result` shape as `scanSale`/`recordSale`
- `SaleEntry.kind?: 'scan' | 'completed'`; `commitSales` completes/frees
- `unscannedBooks` reused unchanged; reminder rows call `recordSale`
  (count from the list) or `markCompleted`

## Steps

1. Tests first, confirmed RED: domain (exact final revenue 55->60 on $5 =
   $25, rejects, idempotency, location freed/reusable, unscanned
   exclusions, draft/old-entry compat), UI (reminder list, count from
   list, mark completed + draft survival + removal, explicit
   submit-anyway label), one Playwright E2E `e2e/story5.spec.ts`.
2. Build minimal domain + SalesView changes. No existing test, gate
   script, or CI edited.
3. Gates: typecheck, lint, unit + coverage, E2E. `npm audit` not run
   (known VM 403); coverage baseline file left untouched for parent.
4. Leave uncommitted; no LOG/BACKLOG checkoff until independent review.

## Review fixes (Dec 19, 2026)

- H1 orphan deadlock: session entries whose book is no longer active
  (completed/removed in another tab, restored draft) render in their own
  section with Remove, independent of the active table rows.
- H2 stale acknowledgement: `submit()` recomputes the unscanned set from
  freshly loaded books; any difference from the set on screen (new book,
  removed book, same-size swap) aborts with a visible message, refreshes
  books and games, and requires re-acknowledgement. All submit aborts
  refresh games too, so re-marking after a game edit uses the new size.
- Money guards: `appendSales` dedupes IDs within a batch;
  `historyConflict` aborts a submit whose entry ID is in history with
  different numbers, which would record a second completed final sale
  for a book, or whose ticket range overlaps a recorded sale (identical
  retry, adjacent ranges, and zero-sale scans pass). Story 9 undo must
  revisit this guard with a reversal/audit record before re-selling.
- `loadDraft` keeps valid, same-day, first-per-book/ID entries instead of
  nuking the count over one bad row, and backs up the raw draft whenever
  anything is discarded or unreadable.
- BACKLOG amended: story 5 is the session-scoped reminder plus explicit
  acknowledgement; the hard across-sessions day-close gate is story 6 AC,
  with "unresolved that day" to be defined in the story 6 plan.
