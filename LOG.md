# Log
## Story 1: Game info — Dec 19, 2026

- **ECC honesty:** no ECC agent definitions in this environment. Planning
  and review followed the ported skills (tdd-workflow, coding-standards,
  verification-loop, security-review). Code and security reviews were fresh
  subagents, not the builder, and not ECC agents.
- **Tests first:** 15 unit/UI tests (2 files failed: `./games` missing) and
  1 Playwright E2E (failed: no form) confirmed RED before implementation.
- **Review:** code review 0 CRITICAL/HIGH, 5 MEDIUM, 8 LOW; security review
  0 CRITICAL/HIGH, 1 MEDIUM, 5 LOW. Fixed anyway before the pattern is
  copied: multi-tab re-read before save, stored-data trim/dedupe, corrupt
  data preserved to a `.backup` key, storage exceptions surface as a visible
  error, `formatCents` negatives. Deferred with reasons: length/magnitude
  caps and digits-only game numbers (decide before story 2, backlog note),
  seeded samples cannot be deleted yet (follow-up story), renumbering must
  be revisited when books reference games, a11y field-error association.
- **Process notes:** `.oxlintrc.json` deleted (dead config; lint is ESLint,
  no gate weakened). `src/test-setup.ts` gained `afterEach(cleanup)` —
  standard Testing Library cleanup, no test weakened. Backlog story-4
  changes in this commit are Sid's Dec 19 answers (zero-based 000-059,
  scan = next ticket, 35->39 = $20 example, running register total).
- **Gates (`npm run check`):** typecheck PASS, lint PASS, 15/15 unit+UI
  PASS, coverage lines **87.09%** (baseline 0 -> 87.09), Playwright E2E
  1/1 PASS. **`npm audit` could not run in this VM**: registry returned
  `403 policy_denied` for the audit endpoint, so `npm run check` exits 1
  at the last step here. The gate script was NOT edited; dependency risk is
  unverified locally and must be confirmed by CI (or Sid's PC) on push.
  Story committed on that explicit caveat, not a faked green.
- **Lesson:** the repository layer is the story. Both reviewers independently
  hit the same localStorage edges (multi-tab, corrupt data, quota) — fixing
  them in story 1 is cheaper than after sales data shares the pattern.

