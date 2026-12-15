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

terminal_path = None
if "--terminal" in sys.argv:
    terminal_index = sys.argv.index("--terminal")
    if terminal_index + 1 >= len(sys.argv):
        out({"error": "--terminal requires an executable path"})
        sys.exit(1)
    terminal_path = sys.argv[terminal_index + 1]
    del sys.argv[terminal_index:terminal_index + 2]

cmd = sys.argv[1] if len(sys.argv) > 1 else "positions"

initialized = mt5.initialize(path=terminal_path) if terminal_path else mt5.initialize()
if not initialized:
    out({"error": f"Cannot connect to MT5: {mt5.last_error()}. Make sure MT5 is running."})
    sys.exit(1)

terminal_info = mt5.terminal_info()
terminal_directory = terminal_info.path if terminal_info else None

# ── positions ─────────────────────────────────────────────────────────────────
if cmd == "positions":
    positions = mt5.positions_get() or []
    result = []
    for p in positions:
        tick = mt5.symbol_info_tick(p.symbol)
        info = mt5.symbol_info(p.symbol)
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
            "pointSize": info.point if info else None,
            "terminalPath": terminal_directory,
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
    positions = mt5.positions_get() or []
    result = []
    for p in positions:
        info = mt5.symbol_info(p.symbol)
        result.append({
            "ticket": p.ticket, "symbol": p.symbol,
            "direction": "BUY" if p.type == 0 else "SELL",
            "entryPrice": p.price_open, "stopLoss": p.sl,
            "takeProfit": p.tp, "lotSize": p.volume,
            "profit": p.profit, "assetClass": classify_symbol(p.symbol),
            "pointSize": info.point if info else None,
            "terminalPath": terminal_directory,
        })
    mt5.shutdown()
    out(result)

# ── check_closed <ticket> <entry> <sl> <tp> <direction> <symbol> ─────────────
elif cmd == "check_closed":
    if len(sys.argv) < 7:
        mt5.shutdown()
        out({"error": "check_closed requires ticket, entry, sl, tp, direction, symbol"})
        sys.exit(1)

    ticket    = int(sys.argv[2])
    entry     = float(sys.argv[3])
    sl        = float(sys.argv[4])
    tp        = float(sys.argv[5])
    direction = sys.argv[6]
    symbol    = sys.argv[7] if len(sys.argv) > 7 else ""

    # Check if still open (by ticket if valid, else by symbol+entry)
    if ticket > 0:
        pos = mt5.positions_get(ticket=ticket)
    else:
        all_pos = mt5.positions_get(symbol=symbol) or []
        pos = [p for p in all_pos if abs(p.price_open - entry) < 0.001]

    if pos and len(pos) > 0:
        mt5.shutdown()
        out({"closed": False, "reason": None, "profit": None})
        sys.exit(0)

    # Position closed — scan history deals
    from datetime import datetime, timezone
    history = mt5.history_deals_get(
        datetime(2000, 1, 1, tzinfo=timezone.utc),
        datetime.now(timezone.utc),
        position=ticket if ticket > 0 else 0
    ) or []

    # If ticket=0, filter by symbol
    if ticket == 0 and symbol:
        history = [d for d in history if d.symbol == symbol]

    close_price = None
    profit = None
    for deal in reversed(history):
        if deal.entry == 1:  # closing deal
            close_price = deal.price
            profit = deal.profit
            break

    reason = "unknown"
    if close_price is not None:
        if tp > 0 and sl > 0:
            tp_dist = abs(close_price - tp)
            sl_dist = abs(close_price - sl)
            reason = "tp_hit" if tp_dist < sl_dist else "sl_hit"
        elif tp > 0 and abs(close_price - tp) < abs(entry - tp) * 0.1:
            reason = "tp_hit"
        elif sl > 0 and abs(close_price - sl) < abs(entry - sl) * 0.1:
            reason = "sl_hit"

    mt5.shutdown()
    out({"closed": True, "reason": reason, "profit": profit})

else:
    mt5.shutdown()
    out({"error": f"Unknown command: {cmd}"})
    sys.exit(1)
