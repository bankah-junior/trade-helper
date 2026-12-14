"""
MT5 Bridge — called by Electron as a child process.
Connects to a running MT5 terminal, reads all open positions,
and prints them as JSON to stdout.

Usage: python mt5_bridge.py
Exit 0 = success, JSON on stdout
Exit 1 = error, message on stderr
"""

import sys
import json

def classify_symbol(symbol: str) -> str:
    s = symbol.upper()
    metals = ["XAU", "XAG", "XPT", "XPD"]
    energy = ["OIL", "WTI", "BRENT", "UKOIL", "USOIL", "NGAS", "GAS"]
    crypto = ["BTC", "ETH", "XRP", "SOL", "BNB", "DOGE", "LTC", "ADA"]
    indices = ["US30", "US500", "NAS", "SPX", "DAX", "GER", "UK100", "JP225", "AUS"]

    if any(m in s for m in metals): return "commodity"
    if any(e in s for e in energy):  return "commodity"
    if any(c in s for c in crypto):  return "crypto"
    if any(i in s for i in indices): return "index"
    # 6-char FX pairs (EURUSD etc.)
    if len(s.replace(".", "")) in (6, 7) and s.isalpha(): return "forex"
    return "stock"

try:
    import MetaTrader5 as mt5
except ImportError:
    print(json.dumps({"error": "MetaTrader5 package not installed. Run: pip install MetaTrader5"}))
    sys.exit(1)

if not mt5.initialize():
    err = mt5.last_error()
    print(json.dumps({"error": f"Could not connect to MT5 terminal: {err}. Make sure MT5 is running."}))
    mt5.shutdown()
    sys.exit(1)

positions = mt5.positions_get()
mt5.shutdown()

if positions is None:
    print(json.dumps([]))
    sys.exit(0)

result = []
for p in positions:
    result.append({
        "ticket":     p.ticket,
        "symbol":     p.symbol,
        "direction":  "BUY" if p.type == 0 else "SELL",
        "entryPrice": p.price_open,
        "stopLoss":   p.sl,
        "takeProfit": p.tp,
        "lotSize":    p.volume,
        "profit":     p.profit,
        "assetClass": classify_symbol(p.symbol),
    })

print(json.dumps(result))
sys.exit(0)
