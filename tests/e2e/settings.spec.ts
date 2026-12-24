import { _electron as electron, expect, test, type Page } from '@playwright/test'
import { access, mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

async function removeTestData(directory: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      await rm(directory, { recursive: true, force: true })
      return
    } catch (error) {
      const code = error instanceof Error && 'code' in error ? error.code : undefined
      if ((code !== 'EBUSY' && code !== 'EPERM') || attempt >= 7) throw error
      await delay(250)
    }
  }
}

test('settings save and an imported MT5 position can be locked safely', async () => {
  const userDataPath = await mkdtemp(path.join(os.tmpdir(), 'trade-helper-e2e-'))
  let app: Awaited<ReturnType<typeof electron.launch>> | undefined
  let testWindow: Page | undefined

  try {
    app = await electron.launch({
      args: ['.'],
      env: {
        ...process.env,
        TRADE_HELPER_E2E: '1',
        TRADE_HELPER_E2E_USER_DATA: userDataPath,
      },
    })
    const window = await app.firstWindow()
    testWindow = window

    await window.getByRole('link', { name: 'Settings' }).click()
    await expect(window.getByRole('heading', { name: 'Settings' })).toBeVisible()
    await window.getByRole('button', { name: 'All instances' }).click()
    await window.getByRole('button', { name: /Save Settings/ }).click()
    await expect(window.getByRole('button', { name: /Saved/ })).toBeVisible()

    const savedScope = await window.evaluate(
      () => window.api.getSettings().then(settings => settings.mt5LockScope),
    )
    expect(savedScope).toBe('all-instances')

    await window.getByRole('link', { name: 'Trade' }).click()
    await window.getByRole('button', { name: 'Fetch from MT5' }).click()
    await expect(window.getByText('EURUSD', { exact: true }).first()).toBeVisible()
    await window.getByRole('button', { name: 'Activate Lock Mode' }).click()
    await expect(window.getByText('LOCKED', { exact: true })).toBeVisible()

    const activeTrade = await window.evaluate(() => window.api.getActiveTrade())
    expect(activeTrade).toMatchObject({
      symbol: 'EURUSD',
      direction: 'BUY',
      stopLoss: 1.09,
      takeProfit: 1.12,
      mt5InstancePath: 'C:\\TestBroker\\terminal64.exe',
      status: 'active',
    })
    await access(path.join(userDataPath, 'trade-helper.json'))

    // Releasing opens the journal prompt, which saves and closes itself
    const [prompt] = await Promise.all([
      app.waitForEvent('window'),
      window.evaluate(
        id => window.api.lockRelease(id, 'manual_close', 'Finished the planned trade', false),
        activeTrade!.id,
      ),
    ])
    await expect(prompt.getByRole('heading', { name: 'Trade unlocked' })).toBeVisible()
    await expect(prompt.getByText('EURUSD BUY')).toBeVisible()
    await prompt.getByRole('button', { name: 'WIN' }).click()
    await prompt.getByLabel('P&L (optional)').fill('12.5')
    await prompt.getByLabel('Reflection').fill('Followed the plan')
    await Promise.all([
      prompt.waitForEvent('close'),
      prompt.getByRole('button', { name: /Save/ }).click(),
    ])

    const journal = await window.evaluate(() => window.api.getAllJournal())
    expect(journal).toMatchObject([
      { tradeId: activeTrade!.id, outcome: 'win', pnl: 12.5, reflection: 'Followed the plan' },
    ])
  } finally {
    try {
      if (app) {
        const closed = app.waitForEvent('close', { timeout: 10_000 })
        if (testWindow && !testWindow.isClosed()) {
          try {
            await testWindow.evaluate(() => window.api.quit())
          } catch (error) {
            if (!testWindow.isClosed()) throw error
          }
        }
        await closed
      }
    } finally {
      await removeTestData(userDataPath)
    }
  }
})
