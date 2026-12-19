# Plan — Story 7: Book sale

Ported ECC skills (tdd-workflow, verification-loop etc.), not ECC agents.
Sample data only. Money is integer cents everywhere. No Other Payouts,
no Drop Amount (Sid does not use them).

## Assumptions (explicit)

- **Active books only.** Unknown, inventory, and already-completed books
  are rejected with a visible error. **Question for Sid:** in the real
  store, does a whole-book sale ever come straight from inventory (a
  customer buys an unopened book that was never put on sale)? This story
  follows the parent spec (inactive rejected) — an inventory book must be
  activated first, then sold. If Sid says inventory book sales happen,
  that is a deliberate follow-up (starting ticket, location, and day-close
  accounting all change), not a silent loosening here.
- **Whole REMAINING book, never the full book value.** Remaining =
  `ticketsPerBook − currentTicket` (zero-based tickets, current = next to
  sell), revenue = remaining × price, price snapshotted into the record,
  integer cents. Example: $5, 60 tickets, current 039 → 21 tickets,
  $105.00. Zero or negative remaining (current at/past the ending) is
  impossible for a sale and is rejected.
- **Distinguishable record:** a sale-history entry with
  `kind: 'book-sale'`, `lastTicket = currentTicket`,
  `currentTicket = ticketsPerBook`, `sold = remaining`. The storage
  validator accepts it only with `sold > 0` and its deterministic ID
  (`book-sale:<key>`) — a `book-sale` row under any other ID is not one
  this app wrote (this also keeps story 5's bogus-kind test honest
  without editing it); story 4
  records without `kind` still load as scans (back-compat, tested). A
  book sale is never a session-draft entry — the draft loader drops
  `book-sale` rows, so a crafted/damaged draft containing one fails
  closed as damaged data instead of submitting through Sales entry.
- **`book-sale` is a final sale everywhere `completed` is.** One shared
  `isFinalSale` in `sales.ts` drives: `commitSales` (book completed,
  location freed), `historyConflict` (a second final sale of either kind
  aborts), and story 6's `completedBookIssues`. Consequences, tested:
  day-close instant total includes the book sale dated D; a book sold on
  D is resolved on D; sold before D is resolved; sold *after* D with no
  D record gives the explicit completed-after-D warning (never silent,
  never a permanent block); completed with no/two final sales still
  blocks as damaged. Without this, story 6 would call every book-sold
  book damaged data forever.
- **Scan mismatch is rejected, never absorbed.** The scanned ticket must
  equal the book's recorded current ticket. A higher scan means uncounted
  ordinary sales; a lower one means the wrong book or bad data. Selling
  from the scanned number would silently re-attribute those tickets to
  the book sale (or vanish them); selling from the recorded number would
  charge for tickets already gone. So: visible error naming both numbers
  and telling the user to count the book in Sales entry first, submit,
  then sell the book. The Find Ticket path has no ticket to mismatch and
  uses the recorded current ticket.
- **Find Ticket fallback:** search *active* books by game number, serial,
  or game name (case-insensitive; dashes/spaces in a key query ignored).
  Inventory/completed books never appear. Choosing a result goes to the
  same confirm step as a scan.
- **Confirm step, bound to what was shown.** Scan/Find only produces a
  quote: book, game name, location, date, current ticket, remaining
  tickets, price, amount. Nothing is written. Cancel does nothing at
  all. Confirm re-loads fresh storage and compares a snapshot of
  everything the figures depend on (date, the book record, the game
  record, the book's history, whether the day is closed, any draft entry
  for the book) — the story 5/6 lesson. Any change (another tab counted
  or completed the book, edited the price, closed the day, drafted the
  book) aborts, sells nothing, refreshes the screen, and requires a
  fresh scan/quote. The snapshot is checked again immediately before
  writing. Changing the date or inputs withdraws a pending quote.
  **Multi-tab atomicity deferred** (as story 6): sequential tabs are
  covered by the fresh checks; localStorage has no lock, so truly
  simultaneous saves are not claimed atomic.
- **Date:** defaults to today (local), selectable, with the same rules as
  sales entry: real calendar date, not future, not before activation,
  not before the book's latest history record, and a closed day is
  locked. A missing/invalid activation date on an active book is damaged
  data and blocks (the pre-activation rule cannot be checked without
  it). Same-day earlier scans are fine: the book sale starts where the
  last submitted scan ended (adjacent ranges; a zero-sale scan that day
  is fine too).
- **Draft interplay.** An unsubmitted draft containing an entry for this
  book (scan or completed, any date — the draft is single-slot) blocks
  the book sale visibly: those counted tickets are not in history yet, so
  "remaining" would be wrong and the draft would double-count or orphan.
  Submit or remove that entry first. A draft for other books, even dated
  the sale day, does not block: it cannot change this book's figures,
  day close still blocks on that draft, and the draft's own submit
  re-checks its unscanned set against fresh storage (story 5).
- **No double sale.** The entry ID is deterministic (`book-sale:<key>`),
  history conflicts abort (second final sale either kind, overlapping
  ticket ranges — e.g. history already past the book's current ticket,
  same ID with different numbers), an already-completed book is
  rejected, and re-confirming a stale quote aborts on the snapshot. The
  one allowed repeat is recovery: if the sale saved but the book update
  failed, re-scanning the same book/date produces the identical entry,
  and confirming completes the book without appending a second record.
- **Damaged data fails closed** (`damagedDataError`, story 6): damaged
  books/sales/closes/draft block quoting and confirming, visibly. A
  missing game blocks too (no price, no sale).
- Location is freed on sale (the slot/bin can be reused immediately).
  No undo here — story 9, with a reversal/audit record, as story 5 noted.

## Interfaces

- `src/bookSale.ts`: `searchActiveBooks(books, games, query)`,
  `quoteBookSale(data, key, date, today, scannedTicket?)`,
  `quoteBookSaleScan(data, barcode, date, today)`,
  `confirmBookSale(storage, quote, today)`, `loadBookSaleData(storage)`,
  `bookSaleSnapshot(...)`
- `sales.ts`: `kind` gains `'book-sale'`; shared `isFinalSale`
- `close.ts`: `completedBookIssues` counts both final kinds
- `BookSaleView` at Alt+5 (Alt+4 stays Day close)

## Steps

1. Tests first, confirmed RED: domain (remaining/cents, scan mismatch,
   unknown/inventory/completed/zero-remaining, date rules, closed day,
   draft block, history conflicts, search, confirm snapshot/cancel
   semantics, recovery, validator back-compat, day-close inclusion +
   completed-after-D warning), UI (scan → confirm → cancel/confirm,
   Find Ticket, fresh-storage abort, damaged, locked day), one
   Playwright E2E `e2e/story7.spec.ts`.
2. Build minimal domain + view. No existing test, gate script, or CI edited.
3. Gates: typecheck, lint, unit + coverage, E2E. `npm audit` not run
   (known VM 403); coverage baseline file left untouched for parent.
4. Leave uncommitted; no LOG/BACKLOG checkoff until independent review.

## Review fixes (supersede the bullets above where they differ)

- Duplicate-ID sales rows in storage (identical or not) are damaged data,
  fail-closed; `historyConflict` checks every same-ID row, and any new
  entry for a book with a final sale aborts (zero-sale scans included) —
  only re-applying the identical recorded final is allowed.
  `completedBookIssues` validates finals even when a record dated D exists
  (counted by ID; duplicate-ID storage is already damaged). Stored entries
  are bounded (tickets ≤1000, price ≤100000c, amount ≤$1,000,000, ID ≤128,
  normalized game number).
- Games are in `damagedDataError`: absent with no books is first run (samples
  seeded); absent once books exist is damaged and `loadGames` never reseeds
  over real books; duplicates/invalid dropped rows fail closed.
- An active book with a final sale blocks day close visibly (section + error).
  Recovery finishes it from the recorded entry alone — completes the book,
  frees the location, writes no sales — even if the day is closed or the
  game's price/size changed (or the game is gone). UI: "Finish recorded
  sale" in Find Ticket, or scanning the ticket it was sold from.
- Ticket gap: a book sale requires current = latest history ticket, or the
  starting ticket with no history; otherwise damaged.
- Find Ticket requires the typed current ticket from the physical book,
  exact match like a scan; the list no longer shows the recorded ticket.
