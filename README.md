<p align="center">
  <a href="https://test-tradehelper.netlify.app"><img src="brand/github-social-preview.png" alt="Trade Helper. Plan it. Lock it. Let it run." width="820"></a>
</p>

<p align="center">
  <a href="https://github.com/bankah-junior/trade-helper/releases/latest"><img src="https://img.shields.io/github/v/release/bankah-junior/trade-helper?color=36e2c4&label=release" alt="Latest release"></a>
  <a href="https://github.com/bankah-junior/trade-helper/actions/workflows/ci.yml"><img src="https://github.com/bankah-junior/trade-helper/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-3ba9f5" alt="MIT licence"></a>
</p>

<p align="center">
  <a href="https://test-tradehelper.netlify.app">Website</a> ·
  <a href="https://github.com/bankah-junior/trade-helper/releases/latest">Download</a> ·
  <a href="#install">Install</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

Trade Helper is a Windows app that closes MetaTrader 5 while your trade is open, so you can't talk yourself out of a plan you made with a clear head. Your position isn't touched: the stop loss and take profit you set stay active at your broker.

## How it works

| 1. It spots your trade | 2. One click closes MT5 |
|---|---|
| <img src="site/img/popup.webp" alt="Popup showing a detected EURUSD buy with entry, stop loss and take profit" width="400"> | <img src="site/img/lock-screen.webp" alt="Full-screen lock showing EURUSD and the written plan" width="400"> |
| A popup appears when you open a position, with the details filled in from MT5. | MT5 closes, and closes again if you reopen it. A trade needs a stop loss before it can be locked. |

| 3. Leaving early takes effort | 4. It unlocks when the trade is done |
|---|---|
| <img src="site/img/close-reason.webp" alt="Close the Trade form with Fear / emotion selected" width="400"> | <img src="site/img/journal-prompt.webp" alt="Journal window after a take profit was hit" width="400"> |
| Say whether the exit is planned or fear, write why, and wait through a countdown. Fear counts as a discipline break. | When MT5's history confirms the close, the lock lifts and the journal opens. |

## Features

- **Two lock styles:** a full-screen overlay or a small floating widget
- **Management window:** when you're in profit, open MT5 briefly to move to breakeven, trail your stop or take a partial
- **Journal and stats:** outcomes, P&L, reflections, win rate, average R:R and discipline breaks
- **Price alerts:** a beep when price reaches your targets
- **Scheduled unlock:** pick a time for the lock to lift by itself
- **Multiple terminals:** lock only the MT5 that holds the trade, or all of them
- **Restart-proof:** an active lock comes back the next time the app starts

<p align="center"><img src="site/img/stats.webp" alt="Stats page with total trades, win rate, P&L and discipline breaks" width="720"></p>
<p align="center"><sub>Screenshots use demo data.</sub></p>

## Install

You need Windows 10 or 11 and MetaTrader 5.

1. Install [Python 3](https://www.python.org/downloads/windows/) and tick **Add python.exe to PATH**.
2. Add the MetaTrader 5 package:
   ```bash
   pip install MetaTrader5
   ```
3. Run `Setup.exe` from the [latest release](https://github.com/bankah-junior/trade-helper/releases/latest), or `Portable.exe` to use it without installing.

The app isn't code-signed yet, so Windows may show a SmartScreen warning.

> [!IMPORTANT]
> Try a full lock and unlock on a demo account before you use it with real money.

Linux packages are published but untested, and reading trades from MT5 needs Windows. There is no macOS version.

## Good to know

- **Anything that needs MT5 running stops while it's locked**, including Expert Advisors and terminal-side trailing stops.
- **MT5 runs hidden for a moment about once a minute** during a lock, so the app can ask whether the trade has closed. If MT5 can't confirm it, the lock stays on and the app tries again.
- **You can still close a trade from your phone.** Trade Helper only controls the PC it runs on.

## Privacy

There are no accounts, analytics or telemetry. Your trades and journal are stored on your PC, with a `.bak` copy of the previous version beside the file:

- Windows: `%APPDATA%\trade-helper\trade-helper.json`
- Linux: `~/.config/trade-helper/trade-helper.json`

The app makes one kind of outside connection. If you set a price alert, it requests that symbol's live price from [BiQuote](https://biquote.io), whose quote may differ from your broker's.

## Settings

| Setting | Default | What it does |
|---|---|---|
| Unlock countdown | 60s | Wait before an early unlock (10–300s) |
| Management window | 30s | How long MT5 stays open to manage a trade (15–120s) |
| MT5 process name | `terminal64.exe` | Change it if your broker's terminal uses another name, or enter a full path |
| MT5 lock scope | Trade's instance | Lock only the terminal that holds the trade, or every matching one |
| Python executable | `python` | Change it if Python isn't on your PATH |

Settings that affect the lock can't be changed while a trade is locked.

## Development

Built with Electron, React and TypeScript, plus a small Python bridge to MT5. You need Node.js 22.12 or newer.

```bash
npm ci
npm run app:start   # build and start the app
npm test            # unit tests, then the desktop test
npm run typecheck
npm run dist        # installers for your platform
```

For live reload, run `npm run dev` and leave it running, then start Electron in a second terminal.

| Folder | Contents |
|---|---|
| `electron/` | Main process: locking, MT5 process control, storage |
| `src/` | React interface |
| `scripts/mt5_bridge.py` | Reads positions and deal history from MT5 |
| `tests/` | Tests, with a [guide to what they cover](tests/test.md). They never touch a real terminal. |
| `site/` | The website, in plain HTML, CSS and JavaScript |
| `brand/` | Logos and [how to use them](brand/README.md) |
| `promo/` | Code that draws the promo film and its soundtrack |

To release, update the version in `package.json` and push a matching tag, such as `v1.9.0`. GitHub Actions builds the installers into a draft release for you to publish.

## Contributing

Bug reports and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md), and report security problems [privately](SECURITY.md).

## Licence and disclaimer

[MIT](LICENSE) © [Anthony Bekoe Bankah](https://anthonybekoebankah.netlify.app/?persona=trade)

Trading carries risk, and nothing here is financial advice. Trade Helper is an independent project and isn't affiliated with MetaQuotes. MetaTrader is a trademark of MetaQuotes Ltd.
