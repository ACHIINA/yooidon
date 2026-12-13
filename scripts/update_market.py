#!/usr/bin/env python3
"""Fetch latest market values for the Yooidon public site.

Sources (no API key needed):
  - S&P 500   : FRED SP500
  - USD/JPY   : FRED DEXJPUS
  - Nikkei225 : FRED NIKKEI225
  - Nasdaq Composite : FRED NASDAQCOM
  - Nasdaq-100 : no FRED daily series used here; add a source or keep manual
  - TOPIX     : no free official daily feed found (JPX TOPIX Web Service is
                a paid product). Kept as a manual entry in data/market.json
                under "topix" until a source is chosen (J-Quants, manual
                weekly update, ...). This script never overwrites a manual
                TOPIX value; it only carries it forward.

FRED values lag a few business days. That is fine for a daily-progress
page, but the final scoring at 2027 year-end should use official closes
recorded in data/actuals.json, not this feed.
"""
import csv
import io
import json
import sys
import urllib.request
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "market.json"

FRED_SERIES = {
    "sp500": "SP500",
    "usdjpy": "DEXJPUS",
    "nikkei225": "NIKKEI225",
    "nasdaq_composite": "NASDAQCOM",
}


def fetch_fred(series_id: str) -> tuple[str, float]:
    start = (date.today() - timedelta(days=30)).isoformat()
    url = f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={series_id}&cosd={start}"
    req = urllib.request.Request(url, headers={"User-Agent": "yooidon-public-kit"})
    last_exc = None
    for _ in range(3):  # FRED can be slow; retry before giving up
        try:
            with urllib.request.urlopen(req, timeout=90) as resp:
                text = resp.read().decode("utf-8")
            break
        except Exception as exc:
            last_exc = exc
    else:
        raise last_exc
    rows = [r for r in csv.DictReader(io.StringIO(text)) if r[series_id] not in ("", ".")]
    if not rows:
        raise RuntimeError(f"no data for {series_id}")
    last = rows[-1]
    return last["observation_date"], float(last[series_id])


def main() -> int:
    market = {}
    if OUT.exists():
        market = json.loads(OUT.read_text(encoding="utf-8"))
    failures = []
    for key, series_id in FRED_SERIES.items():
        try:
            as_of, value = fetch_fred(series_id)
            market[key] = {"value": value, "as_of": as_of, "source": f"FRED {series_id}"}
            print(f"{key}: {value} ({as_of})")
        except Exception as exc:  # keep previous value, report failure
            failures.append(f"{key}: {exc}")
            print(f"WARN {key} fetch failed, keeping previous value: {exc}", file=sys.stderr)
    market.setdefault("topix", {"value": None, "as_of": None,
                                 "source": "manual (no free official daily feed)"})
    market.setdefault("nasdaq100", {"value": None, "as_of": None,
                                     "source": "manual (no free official daily feed)"})
    market["updated_at"] = date.today().isoformat()
    OUT.write_text(json.dumps(market, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return 1 if len(failures) == len(FRED_SERIES) else 0


if __name__ == "__main__":
    raise SystemExit(main())
