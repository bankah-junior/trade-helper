"""
MT5 Bridge — called by Electron as a child process.

Commands (passed as first argument):
  positions          — returns all open positions as JSON array
  tick <SYMBOL>      — returns current bid/ask for a symbol
  poll <tickets...>  — returns open positions + current tick for each,
                       used for auto-detection and live price tracking
  check_closed <ticket> <entry> <direction> <symbol> [wait seconds]
                     — reports whether a position has been fully closed, waiting
                       for a terminal that is still starting up

Exit 0 = success (JSON on stdout)
Exit 1 = error   (JSON {error: "..."} on stdout)
"""

import sys
import json
import time
from datetime import datetime, timedelta, timezone

# Values from the MQL5 ENUM_DEAL_ENTRY and ENUM_DEAL_REASON enumerations
DEAL_ENTRY_IN, DEAL_ENTRY_OUT, DEAL_ENTRY_OUT_BY = 0, 1, 3
DEAL_REASON_SL, DEAL_REASON_TP = 4, 5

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

def fail(message):
    mt5.shutdown()
    out({"error": message})
    sys.exit(1)

class QueryError(Exception):
    pass

def query_mt5(query, *args, **kwargs):
    """Run an MT5 query, keeping "the query failed" distinct from "nothing found"."""
    result = query(*args, **kwargs)
    if result is None:
        error = mt5.last_error()
        if error[0] != 1:  # 1 = RES_S_OK
            raise QueryError(f"MT5 query failed: {error}")
        return []
    return result

def read_mt5(query, *args, **kwargs):
    try:
        return query_mt5(query, *args, **kwargs)
    except QueryError as error:
        fail(str(error))

terminal_info = mt5.terminal_info()
terminal_directory = terminal_info.path if terminal_info else None

# ── positions ─────────────────────────────────────────────────────────────────
if cmd == "positions":
    positions = read_mt5(mt5.positions_get)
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
    positions = read_mt5(mt5.positions_get)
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

# ── check_closed <ticket> <entry> <direction> <symbol> [wait seconds] ────────
# Reports closed only when the deal history proves the whole position was closed.
# A missing position alone is not proof: a terminal that is still starting up or
# syncing with the broker also reports none, so keep looking until the wait ends.
elif cmd == "check_closed":
    if len(sys.argv) < 6:
        fail("check_closed requires ticket, entry, direction, symbol")

    ticket    = int(sys.argv[2])
    entry     = float(sys.argv[3])
    direction = sys.argv[4]
    symbol    = sys.argv[5]
    deadline  = time.monotonic() + (float(sys.argv[6]) if len(sys.argv) > 6 else 0)
    unconfirmed = {"closed": False, "open": False, "reason": None, "profit": None}

    def position_deals():
        if ticket > 0:
            return query_mt5(mt5.history_deals_get, position=ticket)
        # Trades saved before tickets were recorded: find the position by its opening deal.
        # Deal times use the broker's clock, which can be ahead of UTC.
        history = query_mt5(
            mt5.history_deals_get,
            datetime(2000, 1, 1, tzinfo=timezone.utc),
            datetime.now(timezone.utc) + timedelta(days=1),
        )
        opening_type = 0 if direction == "BUY" else 1
        openings = [d for d in history
                    if d.entry == DEAL_ENTRY_IN and d.type == opening_type
                    and d.symbol == symbol and abs(d.price - entry) < 1e-6]
        if not openings:
            return []
        position_id = max(openings, key=lambda d: d.time).position_id
        return [d for d in history if d.position_id == position_id]

    def inspect():
        """Return the answer, or None while MT5 can't tell yet."""
        info = mt5.terminal_info()
        if not info or not info.connected:
            raise QueryError("MT5 is not connected to the broker.")
        if ticket > 0:
            found = query_mt5(mt5.positions_get, ticket=ticket)
        else:
            found = [p for p in query_mt5(mt5.positions_get, symbol=symbol)
                     if abs(p.price_open - entry) < 0.001]
        if len(found) > 0:
            return {"closed": False, "open": True, "reason": None, "profit": found[0].profit}

        deals   = position_deals()
        opened  = sum(d.volume for d in deals if d.entry == DEAL_ENTRY_IN)
        closing = [d for d in deals if d.entry in (DEAL_ENTRY_OUT, DEAL_ENTRY_OUT_BY)]
        if opened <= 0 or sum(d.volume for d in closing) < opened - 1e-8:
            return None
        last = max(closing, key=lambda d: d.time)
        reason = {DEAL_REASON_SL: "sl_hit", DEAL_REASON_TP: "tp_hit"}.get(last.reason, "unknown")
        return {"closed": True, "open": False, "reason": reason, "profit": sum(d.profit for d in closing)}

    while True:
        answer, problem = None, None
        try:
            answer = inspect()
        except QueryError as error:
            problem = str(error)
        if answer or time.monotonic() >= deadline:
            break
        time.sleep(0.5)

    if problem:
        fail(problem)
    mt5.shutdown()
    out(answer or unconfirmed)

else:
    mt5.shutdown()
    out({"error": f"Unknown command: {cmd}"})
    sys.exit(1)
