# Plan — Story 3: Activate books

Ported ECC skills, not ECC agents (same honesty note as before).

## Assumptions (explicit)
- Locations from Sid's store: counter bins 1-68, black machine slots 1-24
  (6x4), green machine slots 1-28 (7x4). Slot is one number for now; the
  row/column board is story 10, which can derive R/C from the number.
- Only an inventory book can be activated; a location held by an ACTIVE book
  is occupied (completed books free their location).
- Starting ticket = the ticket scanned on delivery (`receivedTicket`), never
  assumed 000 — a mid-book delivery stays honest. `currentTicket` starts
  there too; it is story 4's "yesterday" number.
- Same screen as Add books, like JMSC's Add/Activate: scan box on top,
  activate form below, book chosen from an inventory list (the find/search
  fallback when a barcode will not read).
- No drop amount / other payouts anywhere (Sid, Dec 19).

## Interfaces
- `Location { kind: 'counter'|'black'|'green', slot: number }`, `LOCATION_LIMITS`
- `locationLabel(loc)`, `activateBook(books, key, kind, slotText, date)`
- Book gains optional `location, activatedDate, startingTicket, currentTicket`;
  loader validates them and requires them for active books.

## Steps
1. Unit + UI + E2E tests from AC, RED first. 2. Build. 3. Fresh reviews,
fix HIGH/CRITICAL. 4. `npm run check` (audit 403 reported). 5. Commit + LOG.
