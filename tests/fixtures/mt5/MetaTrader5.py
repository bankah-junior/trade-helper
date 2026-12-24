"""Fake MetaTrader5 module for bridge tests. Behaviour comes from the FAKE_MT5 JSON variable."""
import json
import os
from types import SimpleNamespace

_state = json.loads(os.environ["FAKE_MT5"])
_checks = 0


def _rows(name):
    rows = _state.get(name)
    return None if rows is None else [SimpleNamespace(**row) for row in rows]


def initialize(path=None):
    return True


def shutdown():
    pass


def terminal_info():
    """Connected, except for the first "connecting" calls."""
    global _checks
    _checks += 1
    return SimpleNamespace(path=None, connected=_checks > _state.get("connecting", 0))


def symbol_info(symbol):
    return None


def last_error():
    return tuple(_state.get("last_error", [1, "Success"]))


def positions_get(symbol=None, ticket=None):
    rows = _rows("positions")
    if rows is None:
        return None
    return [r for r in rows
            if (symbol is None or r.symbol == symbol) and (ticket is None or r.ticket == ticket)]


def history_deals_get(date_from=None, date_to=None, position=None):
    rows = _rows("deals") if _checks > _state.get("syncing", 0) else []
    if rows is None:
        return None
    if position is not None:
        return [r for r in rows if r.position_id == position]
    return [r for r in rows if date_from.timestamp() <= r.time <= date_to.timestamp()]
