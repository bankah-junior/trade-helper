# Contributing

Thanks for helping. For anything bigger than a small fix, open an issue first so we can agree on the approach.

## Set up

You need Node.js 22.12 or newer and Python 3. MetaTrader 5 isn't needed for the tests.

```bash
npm ci
npm run app:start
```

## Before you open a pull request

```bash
npm run typecheck
npm test
```

- Add a test when you change how locking, unlocking, detection or storage works.
- **Test lock changes on a demo account**, never a live one, and say in the pull request what you tried.
- Keep each pull request to one change.

## Rules the lock depends on

- Only unlock automatically when MT5's deal history confirms that the whole position has closed. An error or an empty reply is not proof.
- Never place, change or close a trade.
- There must always be a way out: a reason and a countdown, not a dead end.
