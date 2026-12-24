# Trade Helper

**Trade with discipline.**

A trading discipline app that locks you out of MT5 while your trade runs, so you stop interfering with your own setups.

Created by [Anthony Bekoe Bankah](https://x.com/iambankah) · [@iambankah](https://x.com/iambankah)

## How it works

1. Enter your trade details (symbol, entry, SL, TP, lot size, timeframe, notes)
2. Click **Activate Lock Mode**
3. MT5 is terminated and a fullscreen overlay covers your screen showing your trade plan
4. To unlock, you must choose a reason, write an explanation, and wait through a cooling-off countdown
5. If you say you're unlocking early out of fear, it's logged as a **discipline break** in your journal
6. After unlocking, the app prompts you to journal the outcome

## Features

- 🔒 Fullscreen overlay with always-on-top — no sneaking past it
- ⏱ Configurable cooling-off countdown (default 60s)
- 📋 Trade journal with outcome, P&L, and reflection
- 📊 Stats page — win rate, discipline break rate, average R:R
- 🕐 Optional auto-unlock at a scheduled time
- 💱 All asset classes — commodities, forex, crypto, indices, stocks

## Requirements

- Windows, with MetaTrader 5 installed. MT5's Python package only supports Windows, so importing and locking trades does not work on macOS, and is untested on Linux. There is no macOS installer.
- Python with the `MetaTrader5` package (`pip install MetaTrader5`).

## Development

```bash
npm install
npm run dev        # Start the Vite dev server and leave it running
npm run app:start  # In a second terminal: build and start Electron
```

## Build

```bash
npm run dist   # Installers for the current platform
```

## Release

Push a tag to trigger the GitHub Actions build for Windows and Linux:

```bash
git tag v1.0.0
git push origin v1.0.0
```

Installers are uploaded as release artifacts automatically.

## Settings

| Setting | Default | Description |
|---|---|---|
| Unlock countdown | 60s | Cooling-off period before the lock releases (10–300s) |
| Management window | 30s | How long MT5 stays open for managing a trade in profit (15–120s) |
| MT5 process name | `terminal64.exe` | Override if your install is different or use a full path |
| MT5 lock scope | Trade's instance | Blocks and restores only the terminal that supplied the selected trade; choose **All instances** to include every matching MT5 terminal |

Settings that affect the lock can't be changed while a trade is locked.

## Checking the trade while locked

MT5 has to be running to report that a trade has closed. About once a minute during a lock, the app pauses the blocker, starts the trade's terminal hidden, asks whether the position has closed, and closes the terminal again. If MT5 can't confirm the close, the lock stays on and the app tries again a minute later.

The lock also survives restarts: if the app or PC restarts, the trade is locked again the next time Trade Helper starts.

## Automated tests

Run `npm test` for the MT5 lock-target unit tests and the Electron settings smoke test. The end-to-end test builds the app and uses an isolated temporary profile; MT5 polling is disabled for that test, so it does not connect to or control a real terminal. Use `npm run test:unit` to run only the fast unit tests, or `npm run test:e2e` for the desktop test. Playwright writes an HTML report to `playwright-report/`; open it with `npm run test:e2e:report`. See [test.md](./tests/test.md) for detailed coverage, safety boundaries, and commands.

GitHub Actions runs the complete test suite and typecheck on Windows for pushes and pull requests to `main`.

## Data

All trade data is stored in a local JSON file in your OS user data directory, with a `.bak` copy of the previous version beside it:
- Windows: `%APPDATA%\trade-helper\trade-helper.json`
- macOS: `~/Library/Application Support/trade-helper/trade-helper.json`
- Linux: `~/.config/trade-helper/trade-helper.json`
