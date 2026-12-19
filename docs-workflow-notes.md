# Workflow notes from Sid's store photos (Dec 19, 2026)
Workflows/fields only. No real inventory, serials, or sales data in this repo; sample data only.

## Main menu structure
Sales Activity: Sales Entry, Book Sale, Drop Amount, Other Payouts.
Game Information: Game Info, Add/Activate Books, User Info, Company Info.
Settled Books, Reports, Configuration, Expire Game / Undo Complete Book, Account Details, Help.
Keyboard-first: every action has an F-key. Our web version: keyboard shortcuts + scanner input focus are first-class.

## Game Information fields (beyond story 1)
Game No. (entered manually, NOT scanned - their UI warns this), Name, Ticket value,
Beginning No. (0), Ending No. (e.g. 59), Slot, Serial # Length, Book Value (derived),
Started On, Expired On.
Implication: tickets-per-book = ending-beginning+1; serial length is per-game config for barcode parsing.

## Barcode format observed
game-serial-ticket, e.g. 1975-100001-035 in system (4-digit game), while printed ticket shows 01975.
Scanner setup drops the leading zero. Parser must normalize: accept 01975 and 1975 as same game,
accept with/without dashes, ticket 3 digits zero-based.

## Add / Activate Books
One scan box (Enter Ticket#). In-stock list per game; Add To Stock; Put On Sale; Delete.
Active list shows total active books count and each book's current ticket.

## Sales Entry screen
Date picker; single Ticket No. scan box at top; table of open books:
GAME#, NAME, $VALUE, SERIAL#, LAST# (full previous barcode), CURRENT#, SOLD#.
Footer: Open Books count, Instant Sale $ and count, Other Payout,
Expected Drop, Total Drops, Drop Amount (cash drops to safe), Shift Details,
Evaluate Entries (the unscanned check), Submit.
Implications: shifts exist (not only day end); drop/cash reconciliation is its own workflow;
Evaluate Entries = unscanned reminder step before Submit.

## Backlog additions to propose
- Drop amount / cash reconciliation (expected vs actual drops)
- Shift details (per-shift sales entry)
- Settled books view
- User info / company info (with configuration story)

## Complete Book Sale
Single scan box: scan ticket OR Find Ticket (search when barcode unreadable), then Complete.
Whole remaining book sold in one action. Find/search fallback is needed wherever scanning is primary.
