"""Optional real historical data for the research notebooks (never the site).

    python3 -I quant/real_data.py fetch --start 2019-01-01            # all demo tickers
    python3 -I quant/real_data.py fetch --tickers AAPL MSFT JPM XOM

Downloads into data/raw/ (git-ignored), which nothing in the deployed site
reads:
  - daily prices per ticker from Stooq (CSV endpoint);
  - the 3-month Treasury bill rate (DTB3) from FRED;
  - Fama–French daily factors from the Kenneth R. French Data Library.
Each file is recorded in data/raw/manifest.json with its URL, UTC retrieval
time, SHA-256 and row count, so every result can be traced to its inputs.

IMPORTANT LIMITATIONS, which `load_historical` repeats in its metadata:
  * Survivorship bias: the universe is TODAY's tickers. Companies that left
    the index, merged or failed are missing, so historical index claims are
    invalid.
  * Price basis: Stooq closes are treated as price-only returns. Whether they
    are split- or dividend-adjusted has NOT been verified here; check the
    provider's documentation before treating them as total returns.
  * Terms of use: verify each provider's current terms yourself. Do not
    redistribute raw downloads (do not commit data/raw or publish it).
  * Missing days are never filled with zero returns; series are aligned on
    common dates and the drops are reported.
The download code has not been run against the live endpoints from the
development sandbox, whose network policy blocks these hosts. The parsers
are tested offline (quant/test_real_data.py).
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import re
import sys
import time
import urllib.request
import zipfile
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
USER_AGENT = "market-city-research-script"
SOURCES = {
    "stooq": "https://stooq.com/q/d/l/?s={symbol}&i=d",
    "fred_dtb3": "https://fred.stlouisfed.org/graph/fredgraph.csv?id=DTB3",
    "french_daily": "https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/F-F_Research_Data_Factors_daily_CSV.zip",
}


# ---------------------------------------------------------------- parsers --
def parse_stooq(text: str) -> pd.Series:
    """Stooq daily CSV → close prices indexed by date. Raises on 'No data'."""
    if not text.strip() or text.strip().lower().startswith("no data"):
        raise ValueError("Stooq returned no data for this symbol.")
    df = pd.read_csv(io.StringIO(text))
    cols = {c.lower(): c for c in df.columns}
    if "date" not in cols or "close" not in cols:
        raise ValueError(f"Unexpected Stooq columns: {list(df.columns)}")
    s = pd.Series(df[cols["close"]].astype(float).values, index=pd.to_datetime(df[cols["date"]]), name="close")
    s = s[~s.index.duplicated()].sort_index()
    if (s <= 0).any():
        raise ValueError("Non-positive prices in Stooq data.")
    return s


def parse_fred(text: str) -> pd.Series:
    """FRED fredgraph CSV → annual decimal rate. '.' and blanks are missing, not zero."""
    df = pd.read_csv(io.StringIO(text), na_values=[".", ""])
    date_col = df.columns[0]
    value_col = df.columns[1]
    s = pd.Series(df[value_col].values, index=pd.to_datetime(df[date_col]), name=value_col).dropna()
    return s.astype(float) / 100.0


def parse_french_daily(raw: bytes) -> pd.DataFrame:
    """Kenneth French daily factors (zip of CSV in percent) → decimal returns."""
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        name = next(n for n in z.namelist() if n.lower().endswith(".csv"))
        text = z.read(name).decode("latin-1")
    header = None
    rows = []
    for line in text.splitlines():
        parts = [p.strip() for p in line.split(",")]
        if header is None and len(parts) > 1 and parts[0] == "" and "Mkt-RF" in parts:
            header = parts[1:]
            continue
        if header and re.fullmatch(r"\d{8}", parts[0] or ""):
            rows.append([parts[0], *map(float, parts[1 : 1 + len(header)])])
        elif header and rows and not re.fullmatch(r"\d{8}", parts[0] or ""):
            break  # the daily table ends at the first non-date line
    if not header or not rows:
        raise ValueError("Could not find the daily factor table.")
    df = pd.DataFrame(rows, columns=["date", *header])
    df.index = pd.to_datetime(df.pop("date"), format="%Y%m%d")
    return df / 100.0


def demo_tickers() -> list[str]:
    """Tickers from the site's seed list (src/data/companies.ts)."""
    text = (ROOT / "src/data/companies.ts").read_text()
    return sorted(set(re.findall(r'\[\s*"([A-Z][A-Z.]{0,6})"\s*,', text)))


def stooq_symbol(ticker: str) -> str:
    return ticker.lower().replace(".", "-") + ".us"


# ---------------------------------------------------------------- fetching --
def _get(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def _record(manifest: dict, key: str, url: str, body: bytes, rows: int, path: Path) -> None:
    manifest[key] = {
        "url": url,
        "retrieved_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "sha256": hashlib.sha256(body).hexdigest(),
        "rows": rows,
        "file": str(path.relative_to(ROOT)),
        "kind": "historical",
    }


def fetch(tickers: list[str], start: str, pause: float = 1.0) -> dict:
    RAW.mkdir(parents=True, exist_ok=True)
    manifest_path = RAW / "manifest.json"
    manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else {}
    failures = {}
    body = _get(SOURCES["fred_dtb3"])
    rf = parse_fred(body.decode())
    rf.to_csv(RAW / "fred_dtb3.csv")
    _record(manifest, "fred_dtb3", SOURCES["fred_dtb3"], body, len(rf), RAW / "fred_dtb3.csv")
    body = _get(SOURCES["french_daily"])
    ff = parse_french_daily(body)
    ff.to_csv(RAW / "french_factors_daily.csv")
    _record(manifest, "french_daily", SOURCES["french_daily"], body, len(ff), RAW / "french_factors_daily.csv")
    prices = {}
    for t in tickers:
        url = SOURCES["stooq"].format(symbol=stooq_symbol(t))
        try:
            body = _get(url)
            s = parse_stooq(body.decode())
            prices[t] = s[s.index >= start]
            _record(manifest, f"stooq:{t}", url, body, len(s), RAW / "prices_close.csv")
        except Exception as e:  # one bad symbol must not abort the run
            failures[t] = str(e)
        time.sleep(pause)  # be polite to a free service
    pd.DataFrame(prices).sort_index().to_csv(RAW / "prices_close.csv")
    manifest["_failures"] = failures
    manifest["_warning"] = __doc__.split("IMPORTANT LIMITATIONS")[1].split("The download code")[0].strip()
    manifest_path.write_text(json.dumps(manifest, indent=2))
    return {"tickers": len(prices), "failures": failures}


# ----------------------------------------------------------------- loading --
def align_returns(prices: pd.DataFrame, min_coverage: float = 0.95) -> tuple[pd.DataFrame, dict]:
    """Simple returns on common dates. Drops tickers with thin history, then
    keeps only dates where every remaining ticker has a price. Never fills."""
    coverage = prices.notna().mean()
    kept = coverage[coverage >= min_coverage].index.tolist()
    dropped_tickers = sorted(set(prices.columns) - set(kept))
    p = prices[kept].dropna(how="any")
    returns = p.pct_change(fill_method=None).iloc[1:]
    report = {
        "dropped_tickers": dropped_tickers,
        "dates_before": int(prices.shape[0]),
        "dates_after": int(returns.shape[0]),
        "first": str(returns.index.min().date()) if len(returns) else None,
        "last": str(returns.index.max().date()) if len(returns) else None,
    }
    return returns, report


def load_historical(min_coverage: float = 0.95) -> tuple[pd.DataFrame, dict]:
    """Aligned daily returns from data/raw plus provenance and caveats."""
    path = RAW / "prices_close.csv"
    if not path.exists():
        raise FileNotFoundError("No downloaded data. Run: python3 -I quant/real_data.py fetch --start 2019-01-01")
    prices = pd.read_csv(path, index_col=0, parse_dates=True)
    returns, report = align_returns(prices, min_coverage)
    manifest = json.loads((RAW / "manifest.json").read_text())
    meta = {
        "data_kind": "historical",
        "return_basis": "price-only (adjustment basis unverified)",
        "universe": "current tickers only: survivorship-biased",
        "alignment": report,
        "sources": {k: v for k, v in manifest.items() if not k.startswith("_")},
        "failures": manifest.get("_failures", {}),
    }
    return returns, meta


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    f = sub.add_parser("fetch")
    f.add_argument("--tickers", nargs="*", help="defaults to the demo city's tickers")
    f.add_argument("--start", default="2019-01-01")
    f.add_argument("--pause", type=float, default=1.0)
    a = ap.parse_args()
    if a.cmd == "fetch":
        out = fetch(a.tickers or demo_tickers(), a.start, a.pause)
        print(f"Downloaded {out['tickers']} tickers into data/raw/ (git-ignored).")
        if out["failures"]:
            print("Failed:", ", ".join(f"{k} ({v})" for k, v in out["failures"].items()))
    return 0


if __name__ == "__main__":
    sys.exit(main())
