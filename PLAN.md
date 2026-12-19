# Plan — Story 1: Game info

Planner note (honesty): no ECC planner agent exists in this environment.
This plan follows the ported ECC skills (`ecc_tdd_workflow`,
`ecc_coding_standards`); it is not ECC's agent definition running.

## Assumptions (explicit)
- No backend yet. Persistence is `localStorage` behind a repository
  module (`src/games.ts`), so a later backend swap touches one file.
- Game number is a string (leading zeros matter, e.g. `01975`); uniqueness
  is exact after trimming.
- Price is entered as dollars text (`5`, `5.00`) and parsed to integer
  cents; more than 2 decimal places is rejected, never rounded silently.
- First run seeds clearly fictional sample games; an existing (even empty)
  stored list is never re-seeded.
- No delete in this story (not in the AC).

## Interfaces first
- `Game { number, name, priceCents, ticketsPerBook }`
- `parsePriceToCents(text): number | null`
- `validateGame(input, existing, editingNumber?): { game } | { errors }`
- `loadGames(storage)`, `saveGames(storage, games)`, `sortedGames(games)`
- UI: one form (add/edit), visible errors, table sorted by number.

## Steps, each with a check
1. Unit tests (domain + UI) and one Playwright E2E from the AC.
   Check: they fail before implementation.
2. Implement `src/games.ts` + `src/App.tsx` minimally.
   Check: unit tests pass.
3. Fresh-subagent code review + security review; fix HIGH/CRITICAL.
4. `npm run check` gates. Check: all pass, coverage not dropping.
5. Commit, check story off, LOG.md reflection.
