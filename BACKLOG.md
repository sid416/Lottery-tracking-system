# Backlog — storeops

One story per iteration. Top unchecked story first. Acceptance criteria (AC)
are the contract tests are written from. Sample data only, never real
customer or store data.

- [x] **Story 1: Game info** — add/edit games manually.
  - Add game: number (unique, required), name (required), price > 0,
    tickets per book a positive integer.
  - Duplicate game number rejected with a visible error; no record added.
  - Invalid inputs (empty name, price 0/negative/malformed, non-integer or
    non-positive tickets) rejected with visible errors; nothing saved.
  - Edit an existing game; number uniqueness still enforced against other games.
  - List shows all games sorted by number; persists across reload (localStorage).
  - Money is integer cents internally, never float dollars.

- [x] **Story 2: Add books** — scan/type a book barcode into inventory.
  - Accept NJ-style barcode `game-book-ticket` (e.g. `01975-100001-035`),
    typed or scanned (scanner = keyboard + Enter).
  - Book lands in inventory with game, book number, received date, status.
  - Unknown game number rejected with error; duplicate book rejected.
  - Malformed barcode rejected with error; nothing saved.

- [x] **Story 3: Activate books** — put an inventory book on sale.
  - Choose an inventory book and a location: counter bin, black machine,
    or green machine (with slot/bin number).
  - Only inventory books can be activated; occupied location rejected.
  - Activation records date and starting ticket.

- [x] **Story 4: Daily sales entry** — scan each active book's current ticket.
  - Answered by Sid (Dec 19, 2026): tickets sell sequentially in
    INCREASING order, starting at zero on activation. Typical book sizes:
    $5 crossword 60 tickets, $10 = 30, $20 = 20, $30 = 20 (game entry is
    manual: name, cost, tickets per book).
  - Confirmed by Sid (Dec 19, 2026): zero-based numbering (a $5 60-ticket
    book is 000-059). The day-end scan reads the ticket still in the
    dispenser (next to sell), so scan number = tickets sold so far in the
    book; daily sold = today scan - yesterday scan. A completed book has
    all tickets sold and no ticket left to scan. Open question closed.
  - Yesterday's ending number is today's beginning number, automatically.
  - Tickets sold and dollars (integer cents) computed per book and in total.
  - Worked example (Sid, Dec 19, 2026): yesterday scan 35, today scan 39
    = 4 tickets; on a $5 game that is $20 in sales. This exact case is a test.
  - Each scan during sales entry updates a visible running register total
    (total sales amount so far this session/day).
  - Impossible movement (negative sales, more than the book holds) flagged,
    not silently accepted.

- [x] **Story 5: Unscanned reminder**
  - Session-scoped reminder (amended Dec 19, 2026, story 5 review): list
    active books not counted in the current counting session/shift — not
    "not scanned today". A book counted in an earlier shift today shows up
    again this session (err toward recounting); a zero-sale scan counts as
    counted; inventory and completed books never appear.
  - From the list: scan the book, or mark it completed. Marking completed
    MUST record the final sale (last ticket -> ticketsPerBook, integer
    cents) — the last tickets have nothing to scan and must not vanish.
  - A partial session submit requires explicit acknowledgement: the
    unscanned books are listed and the button says "Submit anyway — N
    unscanned", never a silent skip. If the active/unscanned set changed
    since that list was shown (e.g. a book activated in another tab),
    submit aborts, refreshes the list, and requires re-acknowledgement.
    A session submit is not a day close and does not lock anything; the
    hard "cannot close unresolved" gate is story 6.

- [x] **Story 6: Day close**
  - Enter online sales, online cancels, online payouts, instant payouts.
  - Day cannot close with active books unresolved that day across sessions
    (moved here from story 5, Dec 19, 2026): every book that must be
    accounted for that calendar day needs a sale record dated that day,
    from any shift — a zero-sale scan counts as resolved, and a book
    completed that day is resolved even though it is no longer active.
    The story 6 plan must define "unresolved that day" exactly before
    tests: books activated that day, books completed/expired that day,
    earlier-shift sessions, and books active at close with only older
    records. Unresolved books are listed and block the close; there is no
    submit-anyway for a day close unless Sid asks for one.
  - Daily net computed in integer cents; day locks after close.
  - Negative or malformed amounts rejected.

- [x] **Story 7: Book sale**
  - Sell a whole book in one action; remaining tickets x price recorded.
  - Book leaves its location and is marked completed via book sale.

- [x] **Story 8: Desktop packaging (Windows)** — approved by Sid Dec 19,
  2026: a downloadable installer (.exe), data surviving updates. Inserted
  ahead of the unbuilt stories, which renumber 8-11 -> 9-12.
  - Electron + electron-builder NSIS installer for Windows; per-user
    install, app data kept on update and on uninstall.
  - Desktop data in a JSON file in the OS user-data folder, never in the
    install folder or browser storage: atomic writes (a crash mid-write
    leaves the previous good file), daily backups kept 14 days, and
    export/import through file dialogs. The web build keeps localStorage
    behind the same storage interface.
  - A corrupt data file fails closed with a visible error and an explicit
    restore-from-backup or import path — never a silent empty store.
    Imports are validated (shape, known keys, size) and the current data
    is backed up before anything is replaced.
  - Renderer has no Node access and loads no remote content; the only
    bridge is an allowlist of known storeops storage keys plus
    export/import/restore, with paths chosen only in main-process dialogs.
  - A new Windows CI workflow builds the installer and uploads it as an
    artifact; the existing check workflow is untouched.

- [x] **Story 9: POS design ("JMSC but modern")** — Sid chose this
  direction Dec 19, 2026, after stories 1-8 shipped as bare unstyled
  forms. Inserted ahead of the unbuilt stories, which renumber 9-12 ->
  10-13. Surface criteria are part of the contract, not decoration:
  - Familiar POS color families, modernized flat (no copied assets,
    branding, or logo; no gradients/bevels/clip art): teal/aqua shell,
    warm red/coral sales tiles, green/yellow game information, blue
    day close. Only screens that exist are shown — no fake/dead buttons.
  - Large tile navigation with the shortcut printed on each tile;
    Alt+1..5 keep working; date in the header; Game info still loads first.
  - Sales entry: scan box prominent at the top with an unmissable focus
    state, banded table with clear LAST#/CURRENT#/SOLD# columns, footer
    totals panel, register total large enough to read across a counter,
    green Submit, red destructive actions.
  - System font stack only (offline app), high contrast, touch targets
    >= 44px, no horizontal page scroll at 1024x768.
  - Logic untouched: all accessible names/labels/roles preserved exactly,
    existing tests and E2E pass unedited, plus one design E2E and viewed
    screenshots with fictional sample data.

- [ ] **Story 10: Reports**
  - Daily and weekly sales by game, payouts, and inventory on hand.
  - Totals reconcile with day-close records; printable/CSV export.

- [ ] **Story 11: Undo completed / expire books**
  - Undo a completed book back to active/inventory with an audit note.
  - Expire books of an ended game; expired books cannot be activated or sold.

- [ ] **Story 12: Slot board + swap recommender**
  - Board of 52 machine slots (black 24, green 28) plus counter.
  - Exposure model on recorded sales; least-moves swaps only above a stated
    threshold, with a full changelog and stated assumptions.

- [ ] **Story 13: Configuration and account details**
  - Store settings (name, locations, thresholds) persisted and validated.
  - No real account credentials stored in the app.

- [ ] **Follow-ups from story 1 review**
  - Done in story 2: digits-only game numbers, leading-zero normalization,
    sane caps, renumber/shrink blocked when books reference a game.
  - Surface "N stored records couldn't be read" in the UI (review M1).
  - Shift details and settled-books view (from workflow notes; drop amount
    and other payouts removed by Sid, Dec 19, 2026 — he does not use them).
  - Delete/archive a game (seeded samples currently permanent).
