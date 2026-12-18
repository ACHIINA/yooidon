#!/usr/bin/env python3
"""Provisional / final scoring for Consensus Scorecard forecasts.

Rules (fixed in advance, matching the Space):
  - Point forecast : error rate = (forecast - actual) / actual
  - Range forecast : in-range first, then narrower width wins
  - Scenario       : main scenario only
  - Revisions      : first and latest forecast per institution+indicator
                     are both scored, so revision quality is visible.

Before the target date, "actual" is the latest market value, so the
ranking is provisional (経過). After the target date, put official
closes in data/actuals.json and the same code produces final scores.

Usage: python3 scripts/score.py [data/forecasts.json]
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def load(name):
    p = ROOT / "data" / name
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}


def score(forecasts, actuals):
    rows = []
    for f in forecasts:
        actual = actuals.get(f["indicator"])
        if not actual or (f.get("value") is None and f.get("range_low") is None):
            rows.append({**f, "actual": None, "error_pct": None})
            continue
        if f.get("range_low") is not None and f.get("range_high") is not None:
            in_range = f["range_low"] <= actual <= f["range_high"]
            width_pct = (f["range_high"] - f["range_low"]) / actual * 100
            rows.append({**f, "actual": actual, "in_range": in_range,
                         "error_pct": 0.0 if in_range else
                         min(abs(f["range_low"] - actual), abs(f["range_high"] - actual)) / actual * 100,
                         "width_pct": width_pct})
        else:
            rows.append({**f, "actual": actual,
                         "error_pct": (f["value"] - actual) / actual * 100})
    scored = [r for r in rows if r["error_pct"] is not None]
    scored.sort(key=lambda r: (abs(r["error_pct"]), r.get("width_pct", 0)))
    for i, r in enumerate(scored, 1):
        r["rank"] = i
    return rows


def main():
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "data" / "forecasts.json"
    forecasts = json.loads(path.read_text(encoding="utf-8"))
    market = load("market.json")
    actuals = {k: v["value"] for k, v in market.items()
               if isinstance(v, dict) and v.get("value")}
    actuals.update(load("actuals.json"))  # official closes override the feed
    for r in score(forecasts, actuals):
        if r["error_pct"] is None:
            print(f"-  {r['institution']} {r['indicator']}: 実績値なし（採点待ち）")
        else:
            print(f"{r['rank']:>2}位 {r['institution']} {r['indicator']} "
                  f"予想{r.get('value', (r.get('range_low'), r.get('range_high')))} "
                  f"実績{r['actual']} 誤差{r['error_pct']:+.2f}%")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
