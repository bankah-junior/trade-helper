import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.resolve(__dirname, '../..')
const python = ['python', 'python3'].find(name => spawnSync(name, ['--version']).status === 0)

function bridge(state: object, ...args: string[]) {
  const result = spawnSync(python ?? 'python', [path.join(root, 'scripts/mt5_bridge.py'), ...args], {
    encoding: 'utf-8',
    env: {
      ...process.env,
      PYTHONPATH: path.join(root, 'tests/fixtures/mt5'),
      PYTHONDONTWRITEBYTECODE: '1',
      FAKE_MT5: JSON.stringify(state),
    },
  })
  return { status: result.status, output: JSON.parse(result.stdout) }
}

const now = Math.floor(Date.now() / 1000)
const position = {
  ticket: 7, symbol: 'EURUSD', type: 0, price_open: 1.1, sl: 1.09, tp: 1.12, volume: 0.2, profit: 5,
}
const deal = {
  position_id: 7, symbol: 'EURUSD', type: 0, entry: 0, price: 1.1, volume: 0.2, profit: 0, reason: 0, time: now - 100,
}
const closing = { ...deal, type: 1, entry: 1, price: 1.106, profit: 12, time: now }
const checkTicket = ['check_closed', '7', '1.1', 'BUY', 'EURUSD']
const checkLegacy = ['check_closed', '0', '1.1', 'BUY', 'EURUSD']
const unconfirmed = { closed: false, open: false, reason: null, profit: null }
const stillOpen = { closed: false, open: true, reason: null, profit: 5 }

// Python is optional on a developer machine but required in CI.
// Each case starts Python several times, which can be slow on a busy machine.
describe.skipIf(!python && !process.env.CI)('MT5 bridge', { timeout: 30_000 }, () => {
  it('reports a failed positions query as an error, not as no positions', () => {
    const failed = { positions: null, last_error: [-10004, 'No IPC connection'] }
    for (const args of [['poll'], ['positions'], checkTicket, checkLegacy]) {
      const { status, output } = bridge(failed, ...args)
      expect(status).toBe(1)
      expect(output.error).toContain('No IPC connection')
    }
  })

  it('reports an empty account as no positions', () => {
    expect(bridge({ positions: [] }, 'poll')).toEqual({ status: 0, output: [] })
    expect(bridge({ positions: null }, 'poll')).toEqual({ status: 0, output: [] })
  })

  it('does not call a position closed without closing deals', () => {
    expect(bridge({ positions: [], deals: [] }, ...checkTicket).output).toEqual(unconfirmed)
    expect(bridge({ positions: [], deals: [deal] }, ...checkTicket).output).toEqual(unconfirmed)
    expect(bridge({ positions: [position], deals: [deal, closing] }, ...checkTicket).output).toEqual(stillOpen)
    expect(bridge({ positions: [position], deals: [] }, ...checkLegacy).output).toEqual(stillOpen)
  })

  it('waits for a terminal that is still connecting or syncing', () => {
    const closed = { positions: [], deals: [deal, closing] }
    // The bridge reads terminal_info once at startup and once per attempt
    for (const slow of [{ connecting: 2 }, { syncing: 2 }]) {
      expect(bridge({ ...closed, ...slow }, ...checkTicket, '10').output.closed).toBe(true)
    }
  })

  it('gives up safely when the wait ends', () => {
    const closed = { positions: [], deals: [deal, closing] }
    expect(bridge({ ...closed, connecting: 99 }, ...checkTicket, '0.6')).toMatchObject({
      status: 1, output: { error: expect.stringContaining('not connected') },
    })
    expect(bridge({ ...closed, syncing: 99 }, ...checkTicket, '0.6').output).toEqual(unconfirmed)
  })

  it('does not treat a partial close as a full close', () => {
    const partial = { ...closing, volume: 0.1 }
    expect(bridge({ positions: [], deals: [deal, partial] }, ...checkTicket).output).toEqual(unconfirmed)
    expect(bridge({ positions: [], deals: [deal, partial, { ...partial, profit: 3 }] }, ...checkTicket).output)
      .toEqual({ closed: true, open: false, reason: 'unknown', profit: 15 })
  })

  it('takes the close reason from MT5 rather than the closest price', () => {
    const reasonFor = (reason: number) =>
      bridge({ positions: [], deals: [deal, { ...closing, reason }] }, ...checkTicket).output.reason
    expect(reasonFor(4)).toBe('sl_hit')
    expect(reasonFor(5)).toBe('tp_hit')
    expect(reasonFor(0)).toBe('unknown')
  })

  it('finds trades saved without a ticket, including deals stamped ahead of UTC', () => {
    const ahead = { ...closing, time: now + 3 * 3600 }
    expect(bridge({ positions: [], deals: [deal, ahead] }, ...checkLegacy).output.closed).toBe(true)

    const other = [{ ...deal, position_id: 8, price: 1.2 }, { ...closing, position_id: 8 }]
    expect(bridge({ positions: [], deals: other }, ...checkLegacy).output).toEqual(unconfirmed)
  })
})
