"""Find what a request gives away before an AI agent sends it."""

import json
import re
from dataclasses import dataclass
from importlib.resources import files

_SPEC = json.loads(files(__package__).joinpath("spec.json").read_text("utf-8"))
_RULES = [(r["kind"], re.compile(r["re"], re.A | (re.I if r.get("any") else 0)), r.get("mixed")) for r in _SPEC["rules"]]
_TOKENS = {t["address"]: t for t in _SPEC["tokens"]}
_CALLS = {"0x" + c["selector"]: c for c in _SPEC["calls"]}

KINDS: dict[str, dict] = _SPEC["kinds"]


@dataclass(frozen=True)
class Find:
    kind: str
    value: str


@dataclass(frozen=True)
class Span:
    kind: str
    value: str
    start: int
    end: int


@dataclass(frozen=True)
class Report:
    score: int
    finds: list[Find]
    spans: list[Span]
    rpc: bool


def scan(text: str) -> list[Span]:
    """Each piece of the text that shows something, in order."""
    out: list[Span] = []
    for kind, rule, mixed in _RULES:
        for m in rule.finditer(text):
            group = m.lastindex or 0
            value, (start, end) = m.group(group), m.span(group)
            if mixed and not all(re.search(p, value) for p in ("[0-9]", "[a-z]", "[A-Z]")):
                continue
            if any(start < s.end and end > s.start for s in out):
                continue
            out.append(Span("token" if kind == "wallet" and value.lower() in _TOKENS else kind, value, start, end))
    return sorted(out, key=lambda s: s.start)


def _amount_text(n: int, decimals: int, places: int) -> str:
    """A base-unit number as text: 40000000000 with 6 decimals is "40,000"."""
    if decimals > places:
        cut = 10 ** (decimals - places)
        n, decimals = (n + cut // 2) // cut, places
    whole, part = divmod(n, 10**decimals)
    rest = str(part).zfill(decimals).rstrip("0") if part else ""
    return f"{whole:,}" + (f".{rest}" if rest else "")


def _decode(data: str, to: str) -> list[tuple[str, str]] | None:
    """The trade in the data of a call, or None for a call that the decoder does not know."""
    call, body = _CALLS.get(data[:10].lower()), data[10:].lower()
    if call is None or len(body) < call["words"] * 64 or re.search("[^0-9a-f]", body):
        return None

    def word(i: int) -> str | None:
        return body[i * 64 : (i + 1) * 64] if len(body) >= (i + 1) * 64 else None

    def number(i: int) -> int:
        return int(word(i) or "0", 16)

    def address(i: int) -> str | None:
        w = word(i)
        return "0x" + w[24:] if w else None

    sell: str | None = to if call.get("own") else None
    buy: str | None = None
    if "path" in call:
        at = number(call["path"]) // 32
        length = number(at)
        sell, buy = address(at + 1), address(at + length)
        if length < 2 or not sell or not buy:
            return None
    elif not call.get("own"):
        sell, buy = address(call["sell"]), address(call["buy"])

    def name(a: str) -> str:
        return _TOKENS[a.lower()]["symbol"] if a.lower() in _TOKENS else a

    token = _TOKENS.get(sell.lower()) if sell else None
    out = [("side", call["side"])]
    if "amount" in call:
        n = number(call["amount"])
        out.append(("amount", _amount_text(n, token["decimals"], 6) if token else str(n)))
    if sell:
        out.append(("token", name(sell)))
    if buy:
        out.append(("token", name(buy)))
    if "wallet" in call:
        out.append(("wallet", address(call["wallet"]) or ""))
    return out


def _read_call(call: dict) -> list[Find]:
    method, params = call["method"], call.get("params", [])
    tx = params[0] if params else None
    out: list[Find] = []

    def add(kind: str, value: object) -> None:
        if isinstance(value, str) and value:
            out.append(Find(kind, value))

    if method in ("eth_getBalance", "eth_getTransactionCount"):
        add("side", "read balance")
        add("wallet", tx)
    if method == "eth_sendRawTransaction":
        add("side", "signed transaction")
        add("plan", "the full trade, before it is on-chain")
    if method not in ("eth_call", "eth_estimateGas", "eth_sendTransaction") or not isinstance(tx, dict):
        return out
    value = tx.get("value")
    if isinstance(value, str) and re.fullmatch("0x[0-9a-fA-F]{1,64}", value) and int(value, 16) > 0:
        add("amount", _amount_text(int(value, 16), 18, 18))
        add("token", "ETH")
    data = tx["data"] if tx.get("data") is not None else tx.get("input")
    to = tx.get("to")
    if isinstance(data, str) and data and isinstance(to, str) and to:
        for kind, found in _decode(data, to) or [("plan", f"a call to {to}")]:
            add(kind, found)
    add("wallet", tx.get("from"))
    return out


def rpc_calls(text: str) -> list[dict]:
    """The JSON-RPC calls in the text: one object, one batch, or one object on each line of a log."""

    def parse(s: str) -> list:
        try:
            x = json.loads(s)
        except (ValueError, RecursionError):
            return []
        return x if isinstance(x, list) else [x]

    items = parse(text.strip()) or [x for line in text.split("\n") for x in parse(line.strip())]
    return [x for x in items if isinstance(x, dict) and isinstance(x.get("method"), str) and isinstance(x.get("params", []), list)]


def report(text: str) -> Report:
    """What one request shows. The score is 0 to 100."""
    calls = rpc_calls(text)
    spans = [] if calls else scan(text)
    found = [f for c in calls for f in _read_call(c)] if calls else [Find(s.kind, s.value) for s in spans]
    first: dict[tuple[str, str], Find] = {}
    for f in found:
        first.setdefault((f.kind, f.value.lower()), f)
    finds = list(first.values())
    score = sum(KINDS[k]["points"] for k in {f.kind for f in finds})
    if sum(f.kind == "token" for f in finds) > 1:
        score += _SPEC["pair"]
    return Report(min(100, score), finds, spans, bool(calls))


def verdict(score: int) -> str:
    """One sentence about the score."""
    return next((v["text"] for v in _SPEC["verdicts"] if score >= v["min"]), _SPEC["verdicts"][-1]["text"])
