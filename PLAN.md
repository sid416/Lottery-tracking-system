# Plan — Story 2: Add books

Planner note (honesty): no ECC planner agent exists here. This plan follows
the ported ECC skills (`ecc_tdd_workflow`, `ecc_coding_standards`).

## Assumptions (explicit)
- Barcode `game-serial-ticket`: serial 6 digits, ticket 3 digits zero-based.
  Printed game may carry a leading zero (`01975`) that the system/scanner
  drops (`1975`); parser normalizes leading zeros on the game number only.
- Dashes optional. Undashed is unambiguous only at fixed lengths: 13 digits
  (4-digit game) or 14 (5-digit game) = game + 6 serial + 3 ticket. Other
  lengths are malformed, never guessed.
- Game numbers digits-only (recommended Dec 19, Sid did not object), applied
  in `validateGame` with leading-zero normalization; story-1 tests already
  use digit numbers, so no existing test changes. Sane caps added with it
  (number <=10 digits, name <=80, price <=$1,000, tickets/book <=1,000).
- A delivered book's scanned ticket must exist in the book
  (`ticket < ticketsPerBook`); a scan of 060 on a 60-ticket book is an error,
  not inventory.
- Duplicate = same normalized game + serial, whatever ticket was scanned.
- Persistence: `localStorage` repository in `src/books.ts`, same corrupt-data
  backup pattern as games. No backend, no router library: view switching in
  `App` with buttons + Alt+1/Alt+2 (F-keys fight the browser).
- Scanner = keyboard + Enter, so one focused text input in a form is the
  whole integration; typing the same barcode is the fallback.

## Interfaces first
- `normalizeGameNumber(text): string | null` (games.ts)
- `parseBarcode(text): { gameNumber, serial, ticket } | null`
- `Book { gameNumber, serial, status, receivedDate, receivedTicket }`
- `addBook(books, games, barcodeText, date): { book } | { errors }`
- `loadBooks(storage)`, `saveBooks(storage, books)`

## Steps, each with a check
1. Unit + UI tests and one Playwright E2E from the AC. Check: RED first.
2. Implement `src/books.ts`, `src/BooksView.tsx`, nav in `App`.
3. Fresh-subagent code + security review; fix HIGH/CRITICAL.
4. `npm run check`; coverage must not drop (npm audit 403 in this VM is
   reported, never worked around).
5. Commit, check story off, LOG.md reflection.
