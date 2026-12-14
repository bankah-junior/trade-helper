import type { Trade, JournalEntry, AppSettings, UnlockReason } from '../electron/types'

declare global {
  interface Window {
    api: {
      lockStart(tradeId: string, scheduledUnlockAt: number | null): Promise<{ success: boolean; message: string }>
      lockRelease(tradeId: string, reason: string, note: string): Promise<{ success: boolean }>
      lockStatus(): Promise<{ isLocked: boolean; tradeId: string | null; lockedAt: number | null }>

      saveTrade(trade: Trade): Promise<{ success: boolean }>
      getActiveTrade(): Promise<Trade | null>
      getAllTrades(): Promise<Trade[]>
      updateTrade(id: string, patch: Partial<Trade>): Promise<{ success: boolean }>

      saveJournal(entry: JournalEntry): Promise<{ success: boolean }>
      getAllJournal(): Promise<JournalEntry[]>

      getSettings(): Promise<AppSettings>
      setSettings(s: Partial<AppSettings>): Promise<{ success: boolean }>

      killMt5(): Promise<{ success: boolean; message: string }>
      launchMt5(): Promise<{ success: boolean; message: string }>
      mt5Status(): Promise<boolean>

      onLockReleased(cb: () => void): () => void
      onCountdownTick(cb: (secondsLeft: number) => void): () => void
    }
  }
}

export {}

