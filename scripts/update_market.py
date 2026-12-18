#!/usr/bin/env python3
"""Fetch latest market values for Consensus Scorecard.

Primary source (no API key needed, fast & reliable on GitHub Actions):
  - S&P 500          : Yahoo Finance ^GSPC (fallback: FRED SP500)
  - USD/JPY          : Yahoo Finance JPY=X (fallback: FRED DEXJPUS)
  - Nikkei 225       : Yahoo Finance ^N225 (fallback: FRED NIKKEI225)
  - Nasdaq Composite : Yahoo Finance ^IXIC (fallback: FRED NASDAQCOM)
  - Nasdaq-100       : Yahoo Finance ^NDX
  - TOPIX            : Yahoo Finance Japan 998405.T (best-effort; preserves previous on failure)

Final scoring at 2027 year-end should use official closes recorded in data/actuals.json.
"""
import csv
import io
import json
import re
import sys
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "market.json"
UA = "Mozilla/5.0 (compatible; ConsensusScorecardBot/1.0)"

YAHOO_SERIES = {
    "sp500": ("^GSPC", "SP500"),
    "usdjpy": ("JPY=X", "DEXJPUS"),
    "nikkei225": ("^N225", "NIKKEI225"),
    "nasdaq_composite": ("^IXIC", "NASDAQCOM"),
    "nasdaq100": ("^NDX", None),
}


def fetch_yahoo(symbol: str) -> tuple[str, float]:
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(symbol)}?range=5d&interval=1d"
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    last_exc = None
    for _ in range(3):
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            res = data["chart"]["result"][0]
            timestamps = res.get("timestamp") or []
            closes = res["indicators"]["quote"][0].get("close") or []
            pairs = [(t, c) for t, c in zip(timestamps, closes) if t is not None and c is not None]
            if not pairs:
                raise RuntimeError(f"no valid close prices for {symbol}")
            ts, close_val = pairs[-1]
            as_of = datetime.fromtimestamp(ts, tz=timezone.utc).strftime("%Y-%m-%d")
            return as_of, round(float(close_val), 2)
        except Exception as exc:
            last_exc = exc
    raise last_exc


def fetch_fred(series_id: str) -> tuple[str, float]:
    start = (date.today() - timedelta(days=30)).isoformat()
    url = f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={series_id}&cosd={start}"
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    last_exc = None
    for _ in range(2):
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                text = resp.read().decode("utf-8")
            rows = [r for r in csv.DictReader(io.StringIO(text)) if r[series_id] not in ("", ".")]
            if not rows:
                raise RuntimeError(f"no data for {series_id}")
            last = rows[-1]
            return last["observation_date"], round(float(last[series_id]), 2)
        except Exception as exc:
            last_exc = exc
    raise last_exc


def fetch_topix_yahoo_jp() -> tuple[str, float]:
    url = "https://finance.yahoo.co.jp/quote/998405.T"
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=20) as resp:
        html = resp.read().decode("utf-8", errors="replace")
    m = re.search(
        r"_CommonPriceBoard__price_[^\"]+\"[^>]*>.*?_StyledNumber__value_[^\"]+\"[^>]*>([0-9,]+\.[0-9]+)<",
        html,
        re.S,
    )
    if not m:
        raise RuntimeError("TOPIX price pattern not found on Yahoo Finance Japan")
    val = round(float(m.group(1).replace(",", "")), 2)
    jst_today = datetime.now(timezone(timedelta(hours=9))).strftime("%Y-%m-%d")
    return jst_today, val


def main() -> int:
    market = {}
    if OUT.exists():
        market = json.loads(OUT.read_text(encoding="utf-8"))

    failures = []
    for key, (yahoo_sym, fred_id) in YAHOO_SERIES.items():
        try:
            as_of, value = fetch_yahoo(yahoo_sym)
            market[key] = {"value": value, "as_of": as_of, "source": f"Yahoo Finance {yahoo_sym}"}
            print(f"{key}: {value} ({as_of}) [Yahoo]")
            continue
        except Exception as y_exc:
            print(f"WARN {key} Yahoo fetch failed: {y_exc}", file=sys.stderr)

        if fred_id:
            try:
                as_of, value = fetch_fred(fred_id)
                market[key] = {"value": value, "as_of": as_of, "source": f"FRED {fred_id}"}
                print(f"{key}: {value} ({as_of}) [FRED fallback]")
                continue
            except Exception as f_exc:
                failures.append(f"{key}: {f_exc}")
                print(f"WARN {key} FRED fallback failed, keeping previous value: {f_exc}", file=sys.stderr)
        else:
            failures.append(f"{key}: yahoo failed")

    # Best-effort TOPIX update (does not fail the whole workflow if Yahoo JP layout changes)
    try:
        as_of, value = fetch_topix_yahoo_jp()
        market["topix"] = {"value": value, "as_of": as_of, "source": "Yahoo Finance Japan 998405.T"}
        print(f"topix: {value} ({as_of}) [Yahoo JP]")
    except Exception as t_exc:
        market.setdefault("topix", {"value": None, "as_of": None, "source": "manual"})
        print(f"WARN topix fetch failed, keeping previous value: {t_exc}", file=sys.stderr)

    market["updated_at"] = date.today().isoformat()
    OUT.write_text(json.dumps(market, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return 1 if len(failures) == len(YAHOO_SERIES) else 0


if __name__ == "__main__":
    raise SystemExit(main())
