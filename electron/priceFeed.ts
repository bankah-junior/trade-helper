import { HubConnection, HubConnectionBuilder, LogLevel } from '@microsoft/signalr'

export interface BiQuoteTick {
  symbol: string
  bid: number
  ask: number
  timestamp?: string
  stale?: boolean
  quoteAgeSeconds?: number
  marketState?: string
}

type QuoteHandler = (tick: BiQuoteTick) => void
type ErrorHandler = (error: string) => void

let connection: HubConnection | null = null
let currentSymbol: string | null = null
let startPromise: Promise<void> | null = null
let onQuote: QuoteHandler | null = null
let onError: ErrorHandler | null = null

async function subscribeAndReadLatest(activeConnection: HubConnection, symbol: string) {
  await activeConnection.invoke('Subscribe', [symbol])
  const latest = await activeConnection.invoke<BiQuoteTick | null>('GetLatestTick', symbol)
  if (!latest) throw new Error(`BiQuote has no quote for ${symbol}.`)
  onQuote?.(latest)
}

export async function subscribeToBiQuote(
  symbol: string,
  quoteHandler: QuoteHandler,
  errorHandler: ErrorHandler,
): Promise<void> {
  onQuote = quoteHandler
  onError = errorHandler

  if (connection?.state === 'Connected' && currentSymbol === symbol) return
  if (startPromise) {
    await startPromise
    if (connection?.state === 'Connected' && currentSymbol === symbol) return
  }
  if (connection) await stopBiQuoteFeed()

  const activeConnection = new HubConnectionBuilder()
    .withUrl('https://biquote.io/hubs/tick')
    .withAutomaticReconnect()
    .configureLogging(LogLevel.Error)
    .build()

  connection = activeConnection
  currentSymbol = symbol
  activeConnection.on('ReceiveTick', (tick: BiQuoteTick) => {
    if (tick?.symbol?.toUpperCase() === currentSymbol?.toUpperCase()) onQuote?.(tick)
  })
  activeConnection.onreconnected(() => {
    if (connection !== activeConnection) return
    void subscribeAndReadLatest(activeConnection, symbol).catch(error => {
      onError?.(error instanceof Error ? error.message : String(error))
    })
  })
  activeConnection.onclose(error => {
    if (connection !== activeConnection) return
    connection = null
    currentSymbol = null
    if (error) onError?.(error.message)
  })

  const starting = (async () => {
    await activeConnection.start()
    await subscribeAndReadLatest(activeConnection, symbol)
  })()
  startPromise = starting
  try {
    await starting
  } catch (error) {
    if (connection === activeConnection) {
      connection = null
      currentSymbol = null
      await activeConnection.stop()
    }
    throw error
  } finally {
    if (startPromise === starting) startPromise = null
  }
}

export async function stopBiQuoteFeed(): Promise<void> {
  if (startPromise) await startPromise.catch(() => {})
  const activeConnection = connection
  connection = null
  currentSymbol = null
  if (activeConnection) await activeConnection.stop()
}
