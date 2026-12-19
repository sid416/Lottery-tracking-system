# Lottery-tracking-system# storeops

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

Data persists in `localStorage` behind a small repository module; there
is no backend yet (explicit assumption, revisited when a story needs one).

## How this is built

One user story per iteration from `BACKLOG.md`: plan in `PLAN.md`, tests
from the acceptance criteria first (confirmed failing), implement,
independent code + security review, `npm run check` gates, reflect in
`LOG.md`. Existing tests, the gate script, and CI are never edited to
make a gate pass; changes to them are proposed in `LOG.md`.
