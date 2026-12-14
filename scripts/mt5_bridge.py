"""
MT5 Bridge — called by Electron as a child process.

Commands (passed as first argument):
  positions          — returns all open positions as JSON array
  tick <SYMBOL>      — returns current bid/ask for a symbol
  poll <tickets...>  — returns open positions + current tick for each,
                       used for auto-detection and live price tracking

Exit 0 = success (JSON on stdout)
Exit 1 = error   (JSON {error: "..."} on stdout)
"""

import sys
import json

def classify_symbol(symbol: str) -> str:
    s = symbol.upper()
    if any(m in s for m in ["XAU","XAG","XPT","XPD","OIL","WTI","BRENT","UKOIL","USOIL","NGAS"]): return "commodity"
    if any(c in s for c in ["BTC","ETH","XRP","SOL","BNB","DOGE","LTC","ADA"]): return "crypto"
    if any(i in s for i in ["US30","US500","NAS","SPX","DAX","GER","UK100","JP225","AUS200"]): return "index"
    if len(s.replace(".","")) in (6,7) and s.replace(".","").isalpha(): return "forex"
    return "stock"

def out(data):
    print(json.dumps(data))
    sys.stdout.flush()

try:
    import MetaTrader5 as mt5
except ImportError:
    out({"error": "MetaTrader5 not installed. Run: pip install MetaTrader5"})
    sys.exit(1)

cmd = sys.argv[1] if len(sys.argv) > 1 else "positions"

if not mt5.initialize():
    out({"error": f"Cannot connect to MT5: {mt5.last_error()}. Make sure MT5 is running."})
    sys.exit(1)

# ── positions ─────────────────────────────────────────────────────────────────
if cmd == "positions":
    positions = mt5.positions_get() or []
    result = []
    for p in positions:
        tick = mt5.symbol_info_tick(p.symbol)
        current = (tick.bid if p.type == 0 else tick.ask) if tick else None
        result.append({
            "ticket":       p.ticket,
            "symbol":       p.symbol,
            "direction":    "BUY" if p.type == 0 else "SELL",
            "entryPrice":   p.price_open,
            "stopLoss":     p.sl,
            "takeProfit":   p.tp,
            "lotSize":      p.volume,
            "profit":       p.profit,
            "currentPrice": current,
            "assetClass":   classify_symbol(p.symbol),
        })
    mt5.shutdown()
    out(result)

# ── tick <SYMBOL> ─────────────────────────────────────────────────────────────
elif cmd == "tick":
    if len(sys.argv) < 3:
        mt5.shutdown()
        out({"error": "tick command requires a symbol argument"})
        sys.exit(1)
    symbol = sys.argv[2]
    tick = mt5.symbol_info_tick(symbol)
    # Also get the live profit from the open position (if any)
    positions = mt5.positions_get(symbol=symbol) or []
    profit = positions[0].profit if positions else None
    mt5.shutdown()
    if not tick:
        out({"error": f"No tick data for {symbol}"})
    else:
        out({"bid": tick.bid, "ask": tick.ask, "profit": profit})

# ── poll — used for auto-detection of new positions ───────────────────────────
elif cmd == "poll":
    # Returns all current open position tickets + their symbols
    # Electron compares this against what it already knows about
    positions = mt5.positions_get() or []
    mt5.shutdown()
    out([{"ticket": p.ticket, "symbol": p.symbol,
          "direction": "BUY" if p.type == 0 else "SELL",
          "entryPrice": p.price_open, "stopLoss": p.sl,
          "takeProfit": p.tp, "lotSize": p.volume,
          "profit": p.profit, "assetClass": classify_symbol(p.symbol)}
         for p in positions])

else:
    mt5.shutdown()
    out({"error": f"Unknown command: {cmd}"})
    sys.exit(1)
