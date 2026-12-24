# Automated Testing Guide

This document describes the automated tests currently in the repository, what each one verifies, how to run them, and what they intentionally do not test.

## Current coverage at a glance

| Test group | Tool | Current cases | What it covers |
|---|---|---:|---|
| Unit tests | Vitest | 99 | MT5 lock scope, lock/release lifecycle, lock IPC and management window, MT5 bridge, persistent data and recovery, price alerts and symbol mappings, and trade statistics |
| Electron end-to-end test | Playwright | 1 flow | Settings persistence, MT5-position import from a fixture, safe activation of a simulated lock, and journaling after release |
| Type checking | TypeScript | — | Static type checking for the application and test-related application code |
| Production build | Vite + esbuild | — | Compiling the renderer and Electron main/preload bundles before the desktop smoke test |

The suite covers the essential trade workflow and high-impact business rules: importing a position, preserving its terminal identity, starting and releasing a lock, persistent settings/trades/journal records, management price targets, and performance statistics. Native MT5 process control and broker connectivity are intentionally not exercised.

## Requirements

- Node.js and npm versions supported by the project. Node.js 22.12 or newer is required; CI uses Node.js 22.
- Install the project dependencies with `npm ci` (or `npm install` during local development).
- Python 3 for the bridge tests. They are skipped locally when Python is missing, but always run in CI. The real `MetaTrader5` package is not needed.
- Tests are designed to run on Windows. The desktop end-to-end test launches the installed Electron dependency and requires a graphical desktop session.

## Commands

Run all tests:

```powershell
npm test
```

Run only the unit tests:

```powershell
npm run test:unit
```

Run only the Electron end-to-end smoke test:

```powershell
npm run test:e2e
```

The end-to-end command first runs `npm run app:build`, downloads Electron if it is missing, then launches Playwright. It writes a browsable HTML report to `playwright-report/index.html` and test attachments/traces to `test-results/`. The report does not open automatically. After the test run, open it in your browser with:

```powershell
npm run test:e2e:report
```

In GitHub Actions, the `playwright-report` artifact is uploaded even when the test job fails, when report files are available. Download the artifact from the workflow run to inspect its HTML report and failure traces.

Run the TypeScript check independently with:

```powershell
npm run typecheck
```

## Unit tests

### MT5 lock target

File: [`mt5LockTarget.test.ts`](./unit/mt5LockTarget.test.ts)
Implementation under test: [`mt5LockTarget.ts`](../electron/mt5LockTarget.ts)

These tests use ordinary in-memory fake terminal records such as a PID and executable path. They do not spawn, terminate, or communicate with real MetaTrader terminals.

### 1. Missing terminal identity fails safely

For the default `trade-instance` scope, both a missing path and a whitespace-only path must produce no lock target. This checks the fail-closed behavior required to avoid accidentally applying the lock to every terminal when the owning terminal is unknown.

### 2. Trade-instance scope selects only the owning terminal

Given two fake terminal installations, the test supplies the first terminal's path with different letter casing and slash direction. It verifies that Windows path normalization still selects only the matching terminal, not the other installation.

It also verifies that the trade target keeps the normalized path for later restoration.

### 3. All-instances scope selects and remembers all terminals

The test verifies that `all-instances` selects every supplied fake terminal and records each executable path in the restore list. It also checks that the configured process name is retained on the target.

### 4. A target remains stable for management and release

The test creates a trade-instance target, then simulates a later process scan in which only the other terminal is present. The original target still refers to the first terminal; the other terminal is not selected. This covers the pure target data used by the lock lifecycle, rather than exercising the actual Electron management-window timer.

### 5. All-instance restore paths are deduplicated

The test provides the same Windows executable path twice with different casing. It verifies that the restore list contains one path for that executable, while selection still includes all supplied process records.

### Trade lock lifecycle

File: [`lockManager.test.ts`](./unit/lockManager.test.ts)

The process manager, database, and Electron windows are replaced with mocks. No operating-system process commands are run.

The cases verify:

1. A failure to suspend the target terminal leaves the app unlocked and does not create lock UI or start the blocker.
2. A successful lock passes the trade's terminal path to the process manager, displays the configured widget, and starts the blocker.
3. Fullscreen mode creates the overlay and hides the main window instead of creating the widget.
4. A second lock is rejected and cannot change the active trade's terminal target.
5. Releasing a lock records completion, reason, note, discipline status, and timestamp; stops the blocker; restores MT5; clears the lock target; and notifies the main window.
6. Releasing when no lock is active is a no-op and does not launch MT5.
7. An active scheduled unlock completes at the configured time and records `auto_timer` as the reason.
8. The manual unlock countdown broadcasts each remaining second and resolves at zero.
9. The journal prompt opens after the lock windows have closed.
10. Overlapping releases complete once, and a release for a different trade is ignored.
11. The lock is still released when MT5 cannot be relaunched.
12. Fullscreen mode finds MT5's display before closing MT5.
13. Overlapping lock requests activate only the first.
14. Auto-unlock times in the past are rejected, and times weeks away do not fire early.
15. After a restart the active trade is locked again, or completed if its auto-unlock time has passed.

### Lock IPC and management window

File: [`ipc.test.ts`](./unit/ipc.test.ts)

Electron, the bridge process, windows, and process manager are mocked. The cases verify that:

- A failed or unconfirmed trade check keeps the lock active and is retried.
- The blocker is paused only during a check, about once a minute, and resumes afterwards.
- Releasing the lock or opening the management window during a check never leaves MT5 blocked, and a refused management request never leaves it unblocked.
- A confirmed close releases the lock and passes the profit to the journal prompt.
- The management window blocks MT5 again when it ends, but never after the lock has been released.
- Management is refused, with MT5 still blocked, unless MT5 confirms the trade is open and in profit.
- Only one management window runs at a time, and a refused one can be retried.
- New positions, an added stop loss, and an added or moved take profit open the detection popup; an open popup is refreshed instead.
- Lock settings are held during a lock while other settings are saved, and a running lock cannot be cleared as stale.
- The discipline answer from a manual unlock is recorded.

### MT5 bridge

File: [`mt5Bridge.test.ts`](./unit/mt5Bridge.test.ts)

Runs the real Python script against a [fake `MetaTrader5` module](./fixtures/mt5/MetaTrader5.py). The cases verify that failed queries are errors rather than empty results, that a close is reported only when closing deals cover the full volume, that close reasons come from MT5, and that the close check waits for a terminal that is still connecting or syncing.

### MT5 process control

File: [`processManager.test.ts`](./unit/processManager.test.ts)

Process commands are mocked, so nothing is listed, started, or stopped. Windows only. The cases verify that a hidden terminal is replaced by a visible one when MT5 is reopened, that it is closed when blocking resumes, that a scan already under way cannot close a terminal after the blocker was paused, and that a failed scan does not leave the next lock aimed at the wrong terminal.

### Settings, trades, and journal persistence

File: [`db.test.ts`](./unit/db.test.ts)

The database tests substitute Electron's user-data path with a fresh temporary directory. They verify:

1. A new profile starts with empty trade/journal collections and the safe `trade-instance` default.
2. Previously saved settings that lack the lock-scope field receive current defaults when read.
3. Updating a trade changes only the requested fields and the active-trade query excludes completed trades.
4. Deleting a trade through the journal deletion function also deletes its associated journal entry.
5. Separate settings updates merge rather than erase earlier settings or defaults.
6. A damaged data file is kept aside and the last good copy is restored.
7. A file that cannot be read is never overwritten, a deleted file starts a new profile, and deleted trades are also removed from the backup.
8. Countdown settings are kept within their limits, including values saved by older versions.

### Price alerts and symbol resolution

File: [`priceAlert.test.ts`](./unit/priceAlert.test.ts)

The seven cases check:

1. Built-in-style mappings, custom mappings, common broker suffix removal, trimming, and case normalization.
2. Exact suffixed-symbol mappings take precedence over a base-symbol mapping.
3. Multiple custom price targets are positive, unique, and compatible with the legacy single-value setting.
4. Multiple points-based targets are calculated in the favorable direction for both BUY and SELL trades.
5. Missing/invalid point size and disabled alerts produce no targets, and alert-mode recognition distinguishes enabled modes.
6. Reaching a price exactly at the target triggers; prices just short of it and non-finite prices do not.
7. A price level between entry and the current price waits for the pullback instead of firing immediately.

### Trade statistics

Files: [`stats.test.ts`](./unit/stats.test.ts), [`stats.ts`](../src/stats.ts)

The three cases verify:

1. Completed trades and journal outcomes produce the expected win/loss/breakeven counts, rounded win rate and P&L, discipline breaks, and average risk/reward.
2. Active trades are not counted as completed and an empty result has zeroed metrics.
3. Completed trades without journal entries still count in total trades and discipline breaks, but do not get an invented outcome or P&L.

## Electron end-to-end test: imported trade and settings

File: [`settings.spec.ts`](./e2e/settings.spec.ts)
Configuration: [`playwright.config.ts`](../playwright.config.ts)

This single Playwright flow:

1. Creates a fresh temporary app-data directory for the test run.
2. Starts the built Electron app, loading the built pages rather than the Vite dev server, with the test-only `TRADE_HELPER_E2E` setting and temporary data path.
3. Opens Settings, selects **All instances**, saves, and reads the saved setting back through the app API.
4. Opens the Trade page and requests a position. In E2E mode, the main process returns a fixed EURUSD position with a test-only terminal path instead of starting Python or connecting to MT5.
5. Activates the lock through the UI. The test-only IPC handler reports a simulated successful lock and never calls the process manager.
6. Checks that the UI shows the locked state and that the persisted trade includes its symbol, direction, SL, TP, terminal path, and active status.
7. Confirms the settings JSON file was written to the isolated temporary directory.
8. Releases the simulated lock, fills in the journal prompt that opens, and checks that the entry was saved and the prompt closed.
9. Closes the app and removes the temporary profile.

The test mode disables the background MT5 poller. It does not import a live position, access a broker account, or kill/relaunch a real MT5 terminal.

## Safety and isolation

- Unit tests use fake process data and pure selection logic. They never call process termination or launch helpers.
- The Electron test writes only to a newly created temporary app-data directory. It does not use or overwrite normal Trade Helper user settings.
- E2E mode is accepted only when the app is not packaged. It disables the background poller, supplies a fixture position, and simulates lock activation. It does not invoke the Python MT5 bridge, connect to a broker, or call process control.
- Avoid adding tests that call `taskkill`, `process.kill`, or launch actual broker terminals. If process-management behavior is tested later, inject or mock the process runner and assert the requested PID/path instead.
- The `TRADE_HELPER_E2E` flag is for automated testing only; do not set it during normal app use.

## Continuous integration

The [`CI workflow`](../.github/workflows/ci.yml) runs on pushes and pull requests targeting `main`, and can also be started manually. On a Windows runner it:

1. Checks out the repository.
2. Installs the pinned dependencies with `npm ci`.
3. Runs `npm run typecheck`.
4. Runs `npm test` (all unit tests, app build, and the Electron workflow).

The release workflow also runs `npm run test:unit` and `npm run typecheck` before packaging a tagged release.

## What is not currently covered

The automated suite currently does **not** verify:

- Actual discovery of MT5 processes via Windows process enumeration or Linux `/proc`.
- That only the expected operating-system PID is terminated, or that a newly launched MT5 process is blocked, on a real system.
- That a real MT5 terminal stays hidden during a trade check, or how long it takes to sync with the broker.
- Running the Python bridge against one or multiple real terminals. Only a fake `MetaTrader5` module is used.
- Automatic detection of new positions or SL/TP changes against a real terminal.
- Live price-feed delivery, stale quote handling, beeps, or visual widget updates when an alert is reached. Only the pure target and threshold logic is covered.
- The timed management window and actual process relaunch/re-blocking in a running Electron app. Lock lifecycle semantics are tested with mocked boundaries.
- Rendering and filtering of journal/statistics pages as full UI journeys. Statistics calculations and journal storage are unit-tested; the app-level smoke test covers the main trade flow.
- Themes, widget resizing, overlay placement, countdown appearance, and other visual behaviors.
- Real MT5 terminal enumeration, OS PID termination, bridge protocol behavior, or installer execution.
- Packaging installers as part of `npm test`. Run the repository's packaging command separately when validating installers.

These are coverage boundaries, not claims that the behaviors are broken. They should be added as deterministic tests with mocked process and MT5 bridge boundaries before attempting to automate tests against a user's live trading terminal.

## Latest local verification

The latest expanded suite was run locally with:

- `npm test` — passed: 99 unit tests and 1 Electron end-to-end flow.
- `npm run typecheck` — passed.
- `git diff --check` — passed.

The CI workflow runs the same test and typecheck commands on GitHub Actions; a local pass does not imply a CI run has already completed.
