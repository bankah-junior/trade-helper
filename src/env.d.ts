/// <reference types="vite/client" />

import type { Trade, JournalEntry, AppSettings, Mt5Position, Mt5Tick, PriceAlertEvent } from '../electron/types'

declare global {
  interface Window {
    api: {
      lockStart(tradeId: string, scheduledUnlockAt: number | null): Promise<{ success: boolean; message: string }>
      lockRelease(tradeId: string, reason: string, note: string, brokeDisc: boolean): Promise<{ success: boolean }>
      lockStatus(): Promise<{ isLocked: boolean; tradeId: string | null; lockedAt: number | null }>
      managementStart(action: string): Promise<{ success: boolean; error?: string }>

      saveTrade(trade: Trade): Promise<{ success: boolean }>
      getActiveTrade(): Promise<Trade | null>
      getAllTrades(): Promise<Trade[]>
      updateTrade(id: string, patch: Partial<Trade>): Promise<{ success: boolean }>

      saveJournal(entry: JournalEntry): Promise<{ success: boolean }>
      getAllJournal(): Promise<JournalEntry[]>
      deleteJournal(ids: string[]): Promise<{ success: boolean }>
      openJournal(tradeId: string): Promise<{ success: boolean }>
      onJournalSaved(cb: () => void): () => void

      getSettings(): Promise<AppSettings>
      setSettings(s: Partial<AppSettings>): Promise<{ success: boolean; message?: string }>

      mt5FetchPositions(): Promise<Mt5Position[] | { error: string }>
      mt5FetchTick(symbol: string): Promise<Mt5Tick | { error: string }>
      mt5PollStart(): Promise<{ success: boolean }>
      mt5PollStop(): Promise<{ success: boolean }>

      appKill(processName: string): Promise<{ success: boolean; error?: string }>
      appLaunch(appPath: string): Promise<{ success: boolean; error?: string }>

      suspendMt5(): Promise<{ success: boolean; message: string }>
      resumeMt5(): Promise<{ success: boolean; message: string }>
      mt5Status(): Promise<boolean>

      widgetShow(): Promise<{ success: boolean }>
      widgetHide(): Promise<{ success: boolean }>
      widgetResize(height: number): Promise<{ success: boolean }>
      detectionClose(): Promise<{ success: boolean }>
      quit(): Promise<void>

      onLockReleased(cb: () => void): () => void
      onCountdownTick(cb: (secondsLeft: number) => void): () => void
      onManagementTick(cb: (secondsLeft: number) => void): () => void
      onNewPosition(cb: (pos: Mt5Position) => void): () => void
      onThemeChange(cb: (theme: AppSettings['theme']) => void): () => void
      onPriceUpdate(cb: (data: { price: number; symbol: string }) => void): () => void
      onPriceFeedError(cb: (message: string) => void): () => void
      onPriceAlert(cb: (event: PriceAlertEvent) => void): () => void
    }
  }
}

export {}
