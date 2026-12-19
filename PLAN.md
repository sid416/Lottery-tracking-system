# Plan — Story 8: Desktop packaging (Windows)

Sid approved Dec 19, 2026: downloadable Windows installer (.exe), data in a
local file with backups/export, surviving updates. Unbuilt stories renumber
8-11 → 9-12 (the two "Story 9 undo/expiry" code comments updated to 10;
LOG history left as written). Ported ECC skills, not ECC agents. Sample
data only. No existing test, gate script, or existing CI edited; one NEW
workflow file.

## Assumptions (explicit)

- **Electron + electron-builder, NSIS, per-user.** `appId
  local.storeops.app` (no domain invented), `productName storeops`,
  version bumped 0.0.0 → 0.1.0 so the installer is not "Setup 0.0.0".
  Per-user install (no admin prompt), directory choosable,
  `deleteAppDataOnUninstall: false` — data lives in `%APPDATA%\storeops`
  (Electron userData), outside the install folder, so installing a newer
  version over the old one, or uninstalling, never touches it. **Unsigned**:
  Windows SmartScreen will warn on first run ("More info → Run anyway");
  code signing needs a paid certificate and is out of scope. Default
  Electron icon (no .ico asset exists yet). No auto-update: Sid installs
  new versions manually; an update server is a deliberate later decision.
- **The installer is built by Windows CI, not this VM.** NSIS cannot be
  verified on Linux here, and no .exe is faked. Locally verified: storage
  module, renderer bridge/UI, web build + E2E, config parses. CI-only: the
  actual NSIS build, install/uninstall behaviour, `npm audit` (403 in this
  VM, real in CI). Nothing here claims the .exe was run.
- **Storage abstraction is the existing `StorageLike`, not a rewrite.**
  Every repository already takes `getItem/setItem`; views currently pass
  `localStorage` directly. New `src/storage.ts` resolves one `appStorage`
  (desktop bridge if the preload exposed one, else `localStorage`) and the
  views pass that instead — a name swap per call site, no domain change.
  Web behaviour, keys, and values are byte-identical to before.
- **Synchronous IPC (`ipcRenderer.sendSync`), deliberately.** The domain's
  fail-closed design depends on synchronous fresh reads (re-load storage,
  compare snapshot, then write — stories 5-7) and on a write that has
  either durably happened or thrown before the UI says "saved"
  (`saveX` returns boolean from a catch). An async cache would break both:
  "fresh" reads would be renderer memory, and a crash could lose a sale the
  UI confirmed. sendSync blocks the renderer for one small local file
  operation in a single-window app; that is the honest trade. Errors cross
  IPC as `{ok:false,error}` and the preload re-throws, so existing catches
  behave exactly as they do for localStorage quota errors. **Scaling
  limit, stated:** every `setItem` rewrites the whole JSON file. At ~100
  books/day the sales history grows a few MB/year, so this is fine for
  years, not forever; SQLite is the revisit if writes ever feel slow.
- **Single instance, single window.** `requestSingleInstanceLock`: a second
  launch focuses the first. Main holds the data in memory (loaded once,
  written whole), so two processes would silently overwrite each other —
  and the localStorage multi-tab caveats of stories 6-7 simply disappear
  on desktop. Editing the JSON file by hand while the app runs is
  overwritten on the next save; that is documented, not guarded.
- **Data file:** `userData/storeops-data.json`,
  `{app:'storeops', version:1, data:{key: string}}` — values are the exact
  strings the repositories already serialize, so export/import and the web
  build speak the same language and no domain validator is duplicated.
  Writes are atomic: write temp file in the same folder, fsync, rename
  over the data file. A crash before the rename leaves the previous good
  file; a leftover temp file is ignored.
- **Daily backups:** `userData/backups/storeops-YYYY-MM-DD.json` (local
  date), created before the first write of a day if today's
  is missing (no write that day, no backup needed: the data did not change) — i.e. it captures the state as the day began, which is the
  state worth restoring. Keep the newest 14, prune older (only files
  matching the daily pattern are ever deleted). First run (no data file)
  makes no backup of nothing.
- **Corrupt fails closed, visibly.** An unreadable/invalid data file is
  never treated as an empty store and never overwritten: every storage
  operation throws, and the app shows a blocking error screen (no views —
  an empty-looking store is how real data gets re-entered over good data)
  offering explicit **Restore latest backup** or **Import**. Restore
  preserves the corrupt file as `storeops-data.corrupt-<timestamp>.json`
  first, then atomically writes the newest valid daily backup. No silent
  auto-restore: it could quietly drop today's sales.
- **Export/import, desktop buttons only.** Web export is easy to want and
  out of scope; the desktop app is where real data will live. Dialogs run
  in main; the renderer never supplies a path to read/write (it sees only
  a result message). Import validates before touching anything: size cap,
  JSON object, `app`/`version` exact, only known top-level fields, every
  key allowlisted, every value a string under cap, games present, base
  keys JSON arrays, draft object-or-null (`.backup` raws may legitimately
  be unparseable, so they are not JSON-checked). Row-level junk is still
  caught after import by the existing loaders + `damagedDataError`, which
  fail closed. A native confirm dialog names the replacement, current data
  is copied to `backups/storeops-before-import-<timestamp>.json` first (a
  corrupt current file is preserved the same way), then the app reloads.
  Cancel changes nothing.
- **IPC allowlist is an exact key set, not a pattern the renderer can
  stretch:** the four `storeops.*.v1` keys, the sales draft, and their
  `.backup` / `.backup.latest` variants. No path traversal is possible —
  keys are object properties in one fixed file, never path segments — and
  `__proto__`-style keys are rejected by the same set (data object is also
  null-prototype). Value must be a string ≤ 64 MiB; import file ≤ 128 MiB
  (generous against years of sales history, bounded against accidents).
  **Future stories that add a storage key must add it to the allowlist**,
  or desktop saves will throw visibly (a loud failure, by design).
- **Renderer lockdown:** `contextIsolation: true`, `nodeIntegration:
  false`, `sandbox: true`, local `loadFile` only, navigation away from the
  app page denied, window-open denied, all permission requests denied,
  and a build-time CSP meta (`default-src 'self'`, `connect-src 'none'`,
  no objects/base/form-action) — the app makes no network requests, so
  the CSP says so. Vite `base: './'` so built assets load from `file://`
  (web build unaffected in practice).
- **Electron code is plain CommonJS** (`electron/*.cjs`): no second
  TypeScript build for three files. The pure storage module
  (`electron/storage.cjs`) has no Electron import and is unit-tested in
  Node through the existing vitest run (`src/desktopStorage.test.ts` + a
  `.d.cts` declaration), so it is inside `npm run check` without editing
  the gate. `main.cjs`/`preload.cjs` are thin wiring and are **not**
  unit-tested or in coverage (coverage includes `src/**` only) — stated,
  not hidden; they are exercised only by running the real app.

## Interfaces

- `electron/storage.cjs`: `createStore(dir, {now?, fs?})` →
  `{getItem,setItem,removeItem,storageError,exportText,importText,restoreLatestBackup}`,
  `ALLOWED_KEYS`, `validateImport(text)` (pure, tested directly)
- `electron/main.cjs`: window, dialogs, IPC (`storeops:storage` sync
  get/set/remove/error; `storeops:export|import|restore` invoke)
- `electron/preload.cjs`: `window.storeopsDesktop` bridge, re-throws IPC errors
- `src/storage.ts`: `DesktopBridge`, `desktopBridge()`, `resolveStorage()`, `appStorage`
- `src/DesktopData.tsx`: desktop-only Export/Import (+ Restore when corrupt)
- `.github/workflows/windows-installer.yml`: windows-latest, npm ci,
  typecheck/lint/unit tests, `npm audit --audit-level=high` (real there),
  build, electron-builder NSIS, upload `release/*.exe` artifact.
  Playwright E2E stays on the existing Ubuntu check workflow (heavy, and
  the web app it tests is identical). Triggers: push to main + manual, so
  an installer exists after every merge without tagging.

## Steps

1. Tests first, confirmed RED: storage module (round-trip, atomic write /
   rename failure leaves old file, leftover temp ignored, daily backup
   creation + 14-day prune + non-backup files untouched, corrupt fails
   closed + restore preserves corrupt, no-backup restore refused,
   export/import round-trip, before-import backup, import rejects wrong
   app/version/unknown key/traversal key/non-string/oversize/empty/
   non-array base, key allowlist + value cap), renderer (storage
   resolution, desktop buttons absent on web / present with bridge,
   export/import messages + reload only on success, corrupt error blocks
   views), one Playwright E2E `e2e/story8.spec.ts` (web mode: no desktop
   bridge, no desktop buttons, data still persists across reload, no
   console errors — honest about not testing Electron).
2. Build minimal storage + bridge + UI + config + workflow.
3. Install electron/electron-builder; if the binary download fails in
   this VM, `--ignore-scripts` and document that CI installs normally.
4. Gates: typecheck, lint, unit + coverage, E2E, web build. `npm audit`
   attempted and reported as-is.
5. Leave uncommitted; no LOG/BACKLOG checkoff until independent review.

## Build notes (Dec 19, 2026)

- Unit/UI tests confirmed RED first (2 files, modules missing). The story 8
  Playwright spec is a web regression guard and passed before the change
  too -- it proves web mode did not break, it was never a RED test.
- Electron installed normally in this VM (45.8.2, electron-builder
  26.18.0), so the real app was smoke-tested on Linux/Xvfb via Playwright
  (script not in the repo gates; `--no-sandbox` only because the VM runs
  as root): bridge present, no require/process in the renderer, CSP did
  not block local assets, game added through the UI landed in the userData
  JSON and survived relaunch, evil key threw, navigation to https was
  denied, corrupt file blocked all views and restore worked with the
  corrupt file preserved, export/import round-tripped with dialogs stubbed
  in main, invalid import rejected visibly. `electron-builder --linux dir`
  packaged cleanly (config/files/asar valid). NSIS, install/uninstall,
  SmartScreen, and `npm audit` remain CI/Windows-only.
- `eslint.config.js` gained a block linting `electron/**/*.cjs` and the
  `release` ignore -- a gate strengthening for new files, disclosed; no
  existing test, gate script, or existing CI was edited.
- Coverage script auto-raised the baseline 96.94 -> 96.99 on the passing
  run, as it is designed to do. Electron JS is not in coverage
  (`src/**` only); storage.cjs is unit-tested, main/preload smoke-tested.

## Review fixes (Dec 19, 2026)

- **A failed restore can no longer delete the data file (was HIGH).**
  Restore used to *rename* the corrupt file aside, then persist; a persist
  failure left no data file, and the next launch would have read that as a
  brand-new empty store. The corrupt file is now **copied** aside and only
  ever replaced by the atomic persist rename, so every failure leaves the
  corrupt file in place, still blocking the app, with the backup retryable.
- **Atomicity is per key, not per operation — stated plainly.** Each
  `setItem` rewrites the whole file atomically (temp, fsync, rename), but
  the domain's multi-key operations are not transactions on desktop any
  more than on the web: sales Submit writes sales, then books, then the
  draft clear as three separate file writes, and a book sale writes sales
  then books. A crash or failure between them leaves the earlier key saved
  and the later one stale. What makes that survivable is the domain design
  that predates desktop, not the file format: identical entry IDs make a
  sales retry a no-double-count completion (`appendSales` dedupes,
  `historyConflict` allows only the identical repeat), a book sale has its
  explicit recovery path, an active book with a final sale blocks day
  close visibly, and a stale draft re-submitted over updated books aborts
  as changed. A real multi-key transaction would mean a new storage
  interface and domain changes; that is a deliberate future story, not a
  claim made here.
- **Restore meets the import bar.** Daily backups now go through
  `inspectImport` (the `validateImport` shape checks plus non-empty games)
  instead of the outer-shape parser alone, so an empty, games-less, or
  misshapen backup is skipped for an older valid one. Import likewise
  refuses an empty games list — a fresh install's export cannot wipe a
  real store. `validateImport` remains the shape layer (its existing tests
  pin that); every path that *replaces* data goes through `inspectImport`.
  The import confirm dialog now names the file, its game/book/sales/close
  counts, and its export date (or says none was recorded), so replacing
  everything is never a blind click. A non-date `exportedAt` is refused.
- **Daily backup and export are atomic too** (temp + fsync + rename): a
  crash mid-copy leaves no half-written file wearing a daily backup's or
  an old export's name — the daily case mattered doubly, since the name
  existing is what skips today's backup.
- **Size caps bite earlier and on the whole file.** Data file, backups,
  and import are size-checked from `stat` before a byte is read (non-files
  refused too). `persist` caps the serialized whole file at the same
  128 MiB the reader accepts, thrown before writing: many large keys can
  no longer add up to a file the app would refuse to reopen, and the
  failure surfaces like any other failed save.
- **Failures are visible.** A rejected async IPC call (main died, dialog
  failed) is an alert in the data panel, not an unhandled rejection;
  `saveDraft` returns a boolean and Sales entry keeps "the sales draft
  could not be saved" on screen until a save succeeds, instead of a count
  the user thinks is safe.
- **Installer CI/config hardened:** top-level `permissions: contents:
  read`, checkout `persist-credentials: false`, electron-builder
  `--publish never` (workflow and `dist:win`), NSIS `allowElevation:
  false` beside per-user, and the lockfile's own version synced to 0.1.0.
- **No CI silent-install/launch smoke, decided rather than faked.** The
  app has no readiness or exit hook, so a Windows runner could only sleep
  and check a process is still alive — timing-flaky, proves little, and
  unrehearsable from this Linux VM; shipping a test-only exit hook to feed
  CI is a worse trade. The reasoning is in the workflow itself. First real
  install stays a manual check on Sid's PC; revisit only if a genuine
  health/version exit ever exists.
- Verified after the fixes: 12 new regression tests
  (`src/story8Review.test.tsx`, RED first — including persist failing
  mid-restore with the corrupt file still in place), full unit suite +
  coverage, E2E, build, and a real Electron launch on Linux/Xvfb with
  dialogs stubbed in main (import confirm showed filename, counts and
  export date; atomic export left no temp). `npm audit` is still 403 in
  this VM and remains CI-real; NSIS/install remains Windows-only.

## Story 9: POS design ("JMSC but modern") — Dec 19, 2026

Sid chose the direction after installing stories 1-8 and finding bare,
unstyled forms. Surface first, per the brainstorming lesson in the
Superpowers skill: the look is a design decision, not paint for later.

- **Familiarity, not copying.** Color families and layout habits from Sid's
  photos (teal/aqua POS, warm sales tiles, green/yellow game information,
  blue closing/config, scan box on top, LAST#/CURRENT#/SOLD# table, footer
  totals), modernized flat. No JMSC assets, branding, logo, gradients,
  bevels, or clip art. Original name and screens only.
- **No home screen, on purpose.** Existing unit and E2E tests expect Game
  info on load, and a counter worker should not pay an extra click every
  launch. The tile menu is the header: five large color-coded tiles, one
  per real screen, shortcut printed on each. Unbuilt screens (reports,
  configuration, settled books) get no fake, dead, or disabled tiles; they
  appear when their story ships.
- **Logic untouched.** No domain file changes. Every accessible name,
  label, role, and visible money/count string stays byte-identical;
  Alt+1..5 keep working. Existing tests and E2E must pass unedited — if a
  selector breaks, the app is fixed, never the test.
- **Counter reality.** Offline system font stack (no web fonts), high
  contrast for glare, targets >= 44px, scanner focus impossible to miss,
  register total readable across the counter, tabular numbers, works at
  1024x768 and up with no horizontal page scroll.
- **Proof.** One design E2E (tiles, shortcuts, scan box and total size via
  computed style/bounding boxes, overflow at 1024x768), full gates, and
  Playwright screenshots with fictional sample data, viewed and fixed
  before committing.
- Inserted as story 9; unbuilt reports/undo/slot-board/configuration
  renumber 9-12 -> 10-13.
