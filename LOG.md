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


## Story 2: Add books — Dec 19, 2026

- **Sid's decision (Dec 19):** he does not use Other Payouts or Drop Amount;
  both removed entirely — no drop/cash-reconciliation story, no drop footer
  fields. Day close keeps online sales/cancels/online payouts/instant
  payouts as he described. Workflow notes updated to match.
- **ECC honesty:** fresh-subagent reviewers following the ported skills, not
  ECC agents.
- **Tests first:** unit/UI files and Playwright E2E confirmed RED (no books
  module, no Books view). One new-test correction during build: a "malformed"
  example was actually a valid 14-digit barcode; fixed to 15 digits. No
  existing test touched.
- **Review:** code 0 CRITICAL, 2 HIGH, 3 MEDIUM; security 0 CRITICAL/HIGH,
  2 MEDIUM. Fixed: renumbering/shrinking a game with books blocked (HIGH),
  legacy `01975`/`1975` games collapse to one normalized game on load with
  caps applied (HIGH), stored books canonicalized/junk dropped, scan-after-
  error selects text so the next scan overwrites, input refocused, games not
  re-parsed per keystroke, backup slot never overwritten, Ctrl/Meta excluded
  from shortcuts. Deferred: UI signal for unreadable stored records (backlog),
  list pagination, multi-tab atomicity, unsaved-form-on-switch.
- **Gates:** typecheck, lint PASS; **31/31 tests**; coverage lines **89.47%**
  (baseline 87.09 -> 89.47); E2E **2/2**. `npm audit` still 403
  `policy_denied` in this VM; check exits 1 only there, gate not edited.
  Dependency risk unverified until CI/Sid's PC.
- **Lesson:** normalization must happen at load, not only at input — legacy
  spellings of the same game are a data-integrity bug, not a display bug.

## Story 3: Activate books — Dec 19, 2026

- **Tests first:** unit/UI/E2E RED (no activateBook, no activate form).
- **Review:** code 0 CRITICAL, 2 HIGH, 2 MEDIUM; security 0 CRITICAL/HIGH/
  MEDIUM, 3 LOW. Fixed: E2E strict-mode cell selector (new test), off-by-one
  in game-shrink guard (active current ticket must exist; completed 60 still
  allows 60), duplicate active locations and current<starting dropped on
  load, slot numbering defined row-major 4 columns and shown as R/C
  (slot 7 = R2C3), kind validated in domain, stored location whitelisted.
  Existing story-2 E2E broke because the activate dropdown also contained
  the serial text; fixed in the app (serial shown grouped), test untouched.
- **Gates:** typecheck, lint PASS; **39/39 tests**; coverage lines **91.37%**
  (baseline 89.47 -> 91.37); E2E **3/3**. `npm audit` still 403
  `policy_denied` in this VM, gate not edited, dependency risk unverified
  until CI/Sid's PC.
- **Lesson:** define numbering conventions (row-major slots) the day data is
  first stored, not when the board is drawn.

## Story 4: Daily sales entry — Dec 19, 2026

- **Tests first:** RED, incl. Sid's exact 35->39=$20, zero sales, lower than
  yesterday, beyond ending, unknown, not active, duplicate-scan update,
  manual fallback. Session scans, running register total, Submit commits
  (price snapshotted, integer cents). No drop/payout fields.
- **Review:** code 2 CRITICAL, 2 HIGH; security 2 HIGH (same two money bugs).
  All fixed: real-calendar date required in the domain (empty date destroyed
  a committed sale), entry IDs + idempotent append (retried submit
  double-counted), draft session persisted across view switch/reload, story 5
  AC amended so marking completed records last->ticketsPerBook revenue,
  stale-price check at submit, remove-entry escape. Deferred: corrupt-history
  UI warning/rotating backup, out-of-order date guard, session-vs-day register
  total (currently session; confirm with Sid), export/backup before real use.
- **Gates:** typecheck, lint PASS; **52/52 tests**; coverage lines **93.19%**
  (baseline 91.37 -> 93.19); E2E **4/4**. `npm audit` still 403
  `policy_denied` in this VM; check exits 1 only there, gate untouched,
  dependency risk unverified until CI/Sid's PC.
- **Lesson:** the math was right and the money still leaked at the edges —
  dates, retries, and unsubmitted state are where tracking apps lose money.

## Story 5: Unscanned reminder — Dec 19, 2026

- **Tests first:** 13 new unit/UI RED + E2E RED. Session-scoped reminder (earlier-shift books reappear; zero-sale counts), completed = draft entry recording last->ticketsPerBook integer cents (55->60 $5 = $25), slot freed on submit, explicit "Submit anyway — N unscanned" label. True two-step incompatible with unedited story-4 UI test; disclosed in PLAN, not hidden. Day-close hard gate moved explicitly into story 6 AC.
- **Review:** fresh subagents following ported ECC skills, not ECC agents. Code 2 HIGH, security 1 HIGH (same deadlock). Fixed: orphan entries removable independent of active rows; submit recomputes unscanned set from fresh storage and aborts for re-acknowledgement if changed; games refresh; draft dedupe/keep-valid/backup; batch dedupe; history conflict guard (ID changed, second completion, overlapping ticket range). Story 9 undo must add reversal records before re-selling tickets.
- **Gates:** typecheck, lint PASS; **79/79 tests**; coverage **95.21%** (93.19 -> 95.21); E2E **5/5**. `npm audit` 403 policy_denied in VM, gate untouched, dependency risk unverified until CI/Sid's PC.
- **Open question remains:** register total session-only vs whole-day; left session-only, Sid to confirm.
- **Lesson:** acknowledgement must be checked against fresh data, or it is theatre.

## Story 6: Day close — Dec 19, 2026

- **Tests first:** 22 RED + E2E RED. Hard gate: active unresolved that day blocks (zero-sale resolves, older/future records do not, activated-after excluded so yesterday stays closable, draft that day blocks). Instant derived; net = instant + online sales - cancels - online payouts - instant payouts, cents. Warnings require distinct confirm. Locked; sales into closed day blocked entry+submit.
- **Review:** fresh subagents, ported ECC skills not agents. Code 3 HIGH, security 2 HIGH. Fixed: close/confirm bound to displayed snapshot (fresh changes abort+refresh), completed-after-D explicit warning (no final sale = damaged block), sale dates validated (activation/future/latest history), corruption fail-closed for closes/books/sales/draft, channel warnings, amount reset, history overlap/unknown block, caps, activation blocked on closed today. Multi-tab simultaneous atomicity deferred, sequential covered.
- **Gates:** **122/122**, coverage **95.9%** (95.21 -> 95.9), E2E **6/6**, typecheck/lint PASS. npm audit 403 VM, gate untouched.
- **Open questions for Sid:** (1) online sales on terminal report gross or already net of cancels? Formula subtracts cancels; if report is net, double-subtract. (2) register total session-only vs whole-day, still session-only.
- **Lesson:** a lock must fail closed; corrupt data silently unlocking a day is worse than blocking.

## Story 7: Book sale — Dec 19, 2026

- **Tests first:** 27 RED + E2E. Scan or Find Ticket (typed physical ticket exact match), remaining x price cents (039/60 $5 = $105), confirm showing amount, snapshot-bound, location freed, kind book-sale final for day close.
- **Review:** fresh subagents ported ECC skills not agents; code 1 HIGH security 2 HIGH. Fixed duplicate-ID damaged, games fail-closed, active-final blocks close + recorded-entry recovery (no new money, even closed day), caps, ticket gap, any entry after final aborts.
- **Gates:** **161/161**, coverage **96.94%**, E2E **7/7**. npm audit 403 VM.
- **Open:** inventory whole-book sales? Currently inactive rejected. Cancels gross/net and register total still open.
- **Lesson:** recovery is its own state transition, not quoting again.

## Story 8: Desktop packaging (Windows) — Dec 19, 2026

- **Sid decision:** approved downloadable Windows desktop app; inserted as story 8, unbuilt stories renumbered 9-12.
- Electron + electron-builder NSIS (per-user, data preserved), userData JSON file behind same StorageLike interface, atomic temp+fsync+rename, daily backups 14, export/import with counts confirm, corrupt fail-closed + restore. Secure: contextIsolation, sandbox, no Node/remote, CSP, IPC exact key allowlist, paths only in main dialogs.
- **Review:** fresh subagents ported ECC skills not agents; 1 HIGH (failed restore could delete data file) fixed + mediums (empty import, atomic backup/export, size caps, CI permissions, publish never, draft save errors visible).
- **Verified locally:** 196/196 tests, coverage 97.02% (src only; electron storage unit-tested, main/preload smoke), E2E 8/8, real Electron Linux/Xvfb smoke, linux builder dir packaging. **CI/Windows only, NOT verified:** NSIS .exe, install/upgrade/uninstall, SmartScreen (unsigned: More info -> Run anyway), real npm audit (VM 403). No exe faked. Windows workflow windows-latest uploads installer artifact.
- **Lesson:** restore paths need the same fail-closed care as write paths.

## Audit overrides — Dec 19, 2026 (Sid approved option 1, no gate change)

- First real CI audit failed at `--audit-level=high`. Severity check (OSV):
  only **tar 7.5.24 was HIGH** (21 HIGH + 1 moderate, fixed 8.0.0/8.0.2).
  glob 7.2.3, minimatch 9/10, semver 7.7.4 advisories are MODERATE.
- Overrides applied: `tar@7 -> ^8.1.10`, `minimatch@10 -> ^11.0.19`,
  `semver@7 -> ^7.8.6`. Gate script and workflows untouched.
- **glob override tried and proven to break the builder:** glob 14's
  promise API vs @electron/asar's `promisify(glob.glob)` callback API —
  asar.createPackage silently produced no archive. Reverted; glob 7's
  moderate advisory (ignore pattern bypass with braces in cwd) stays,
  below the high gate, until electron-builder updates asar.
  minimatch 9 (@electron/universal, mac-only path) also stays moderate:
  npm version-selector/parent overrides for it either didn't apply or
  forced minimatch 11 onto minimatch-3 consumers (glob 7), breaking them.
- Verified: OSV scan of new lockfile (501 packages) = only glob 7.2.3 +
  minimatch 9.0.9 moderate, zero high, zero production. Local gates
  typecheck/lint/tests/coverage 97.02%/E2E 8/8 PASS; asar + tar 8 extract
  smoke; electron-builder Linux dir packaging PASS (app.asar 8.3 MB).
  npm audit still 403 in VM; CI is the real audit.
- Lesson: check advisory severity before overriding; a moderate forced
  major upgrade can break the build more than the vulnerability.

## Story 9: POS design ("JMSC but modern") — Dec 19, 2026

- **Why:** stories 1-8 shipped tested logic with bare unstyled forms; Sid
  installed it and chose "JMSC but modern." Surface criteria now in
  BACKLOG, per the brainstorming lesson. Inserted as story 9; unbuilt
  reports/undo/slot-board/configuration renumber 9-12 -> 10-13.
- **Design:** deep-teal top bar with the date; the menu is five large flat
  tiles in the familiar families (green Games, yellow Books, red Sales,
  blue Day close, burnt-orange Book sale), shortcut pill on each, active
  tile ringed and underlined. No home screen: Game info still loads first
  (existing tests expect it, and a counter worker should not pay an extra
  click). No fake/disabled tiles for unbuilt screens. Scan box is a dark
  teal panel at the top of Sales/Books/Book sale, 64px, monospace, amber
  focus ring a scanner user cannot miss. Banded tables, teal header,
  LAST#/CURRENT#/SOLD# in mono with CURRENT/SOLD large; amber unscanned
  panel; dark footer register panel, total 36px, green Submit, red
  destructive. System fonts only, tabular numbers, targets >= 44px.
  No copied assets, branding, logo, gradients, or bevels.
- **Logic untouched, proven not claimed:** domain files unchanged, every
  accessible name/label/role/money string identical (nav keeps an explicit
  aria-label "Sales [Alt+3]" etc.), Alt+1..5 unchanged. Existing 196 unit
  tests and 8 E2E passed **unedited**; design E2E was RED first (21px
  tiles) and now pins tile size/colors, Alt+3, focused >=56px scan box,
  >=28px register total, and no horizontal scroll at 1024x768.
- **Review, honestly:** a separate documented **self-review pass**, not a
  fresh subagent (depth limit this run), following ecc_security_review +
  ecc_coding_standards. Security: no secrets, no remote fonts/URLs/@import
  in CSS or TSX, no new inputs, dependencies, IPC, or storage; screenshot
  script seeds fictional data through the UI against a local dev server.
  Code: class names + one Topbar component only. Findings fixed before
  commit: Remove button clipped at 1024 (table density + wrapping),
  cramped direct labels on Book sale, notice width. Contrast computed, not
  eyeballed: tiles 5.25-8.73:1, labels >= 6.26:1. Known minor: header date
  is render-time, so an app left open past midnight shows the old date
  until a view change/reload — same as the screens' default dates.
- **Screenshots viewed before commit** (`docs/screenshots/`, fictional
  sample data, `scripts/screenshots.mjs`): game info, books, sales entry
  with 6 books / 4 scans / $167.00 total, sales at 1024x768, day close,
  book sale.
- **Gates:** typecheck, lint PASS; **196/196**, coverage **97.02%**
  (unchanged baseline, check-coverage PASS), E2E **9/9**, build PASS.
  `npm audit` 403 policy_denied in VM, gate untouched; CI is the real audit.
- **Lesson:** the surface is part of the product. Eight correct stories
  still read as "my bad asking you to create" until it looked like the
  counter it runs on.
