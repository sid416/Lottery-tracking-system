# Plan — Story 4: Daily sales entry

Ported ECC skills, not ECC agents.

## Assumptions (explicit, from Sid Dec 19)
- Tickets zero-based, increasing; scan = next ticket in dispenser, so scan
  number = sold so far; daily sold = today - yesterday. Yesterday is the
  book's `currentTicket`, carried automatically. 35 -> 39 on $5 = 4 = $20.
- A scan must be a ticket that exists: `last <= scan < ticketsPerBook`.
  Lower than yesterday is an error (never negative sales); 060 on a
  60-ticket book is an error (a sold-out book has nothing to scan — story 5
  marks it completed). Zero sales is a valid scan.
- Scans collect in a session; nothing is committed until Submit, which
  advances each book's `currentTicket` and appends sale records (price
  snapshotted in integer cents, so a later price edit cannot rewrite history).
  Re-scanning a book in the same session UPDATES its entry, visibly — one
  entry per book per session, never double-counted.
- Multiple sessions per date are allowed (shifts). Date locks once a session
  has entries. Unscanned active books are counted and exposed
  (`unscannedBooks`) as story 5's seam; story 4 does not block submit on them.
- Table like the store screen: GAME# NAME $VALUE SERIAL# LAST# CURRENT#
  SOLD#, open-books count, running register total. No drop amount, no other
  payouts (Sid, Dec 19). Find/manual fallback: pick active book, type ticket.

## Interfaces
- `SaleEntry { date, gameNumber, serial, lastTicket, currentTicket, sold,
  priceCents, amountCents }`
- `scanSale(books, games, entries, barcode, date)`, `recordSale(..., key, ticket, date)`
- `sessionTotal(entries)`, `commitSales(books, entries)`, `unscannedBooks(books, entries)`
- `loadSales/saveSales` repository, same corrupt-backup pattern

## Steps
1. Tests RED (incl. all edge cases). 2. Build. 3. Fresh reviews. 4. Gates
(audit 403 reported). 5. Commit + LOG.
