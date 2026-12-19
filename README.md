# storeops

A lottery store operations tracker: game info, book inventory and
activation, daily sales entry by scanning books, day close with online
sales and payouts, reports, and eventually a machine slot board with a
swap recommender.

Our own implementation of common retailer workflows. Sample data only —
no real customer or store data anywhere in this repo.

## Run

```sh
npm install
npm run dev        # app
npm run check      # types, lint, unit tests + coverage (must not drop),
                   # Playwright E2E, npm audit (high+)
```

There is no backend. The web build persists in `localStorage` behind a
small repository module; the desktop build uses the same interface over a
JSON data file in the OS user-data folder (`%APPDATA%\storeops` on
Windows), with atomic writes, 14 daily backups, and export/import.

## Windows desktop app

The installer is built by the `windows-installer` GitHub Actions workflow
(on every push to main, or run it manually): open the run, download the
`storeops-windows-installer` artifact, unzip, and run the `.exe`. It is
unsigned, so Windows SmartScreen warns the first time — "More info", then
"Run anyway". Install is per-user (no admin), and data lives outside the
install folder, so installing a newer version over the old one — or
uninstalling — keeps your data. Use **Export data** in the app for a copy
you can keep anywhere; **Import data** validates the file and backs up the
current data before replacing anything.

Locally: `npm run desktop` builds and launches the app; `npm run dist:win`
builds the NSIS installer (on Windows).

## How this is built

One user story per iteration from `BACKLOG.md`: plan in `PLAN.md`, tests
from the acceptance criteria first (confirmed failing), implement,
independent code + security review, `npm run check` gates, reflect in
`LOG.md`. Existing tests, the gate script, and CI are never edited to
make a gate pass; changes to them are proposed in `LOG.md`.
