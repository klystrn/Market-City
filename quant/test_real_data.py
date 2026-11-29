"""Offline tests for the real-data parsers and alignment.

    python3 -I quant/test_real_data.py

The inputs below are tiny FORMAT SAMPLES written by hand to mimic each
provider's file layout. Their numbers are arbitrary and are not market data.
"""
import io
import sys
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
import real_data as rd  # noqa: E402

STOOQ_SAMPLE = "Date,Open,High,Low,Close,Volume\n2024-01-02,1,1,1,10.0,5\n2024-01-03,1,1,1,11.0,5\n2024-01-04,1,1,1,9.9,5\n"
FRED_SAMPLE = "observation_date,DTB3\n2024-01-02,5.00\n2024-01-03,.\n2024-01-04,4.50\n"
FRENCH_SAMPLE = (
    "This file was created using the 202401 CRSP database.\n\n"
    ",Mkt-RF,SMB,HML,RF\n"
    "20240102,   1.00,  -0.50,   0.25,  0.020\n"
    "20240103,  -2.00,   0.10,   0.00,  0.020\n"
    "\nCopyright 2024 Kenneth R. French\n"
)


def zipped(text: str) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("F-F_Research_Data_Factors_daily.CSV", text)
    return buf.getvalue()


def main() -> None:
    s = rd.parse_stooq(STOOQ_SAMPLE)
    assert list(s.values) == [10.0, 11.0, 9.9]
    try:
        rd.parse_stooq("No data")
        raise AssertionError("empty Stooq accepted")
    except ValueError:
        pass

    rf = rd.parse_fred(FRED_SAMPLE)
    assert len(rf) == 2, "'.' is missing, not zero"
    assert abs(rf.iloc[0] - 0.05) < 1e-15

    ff = rd.parse_french_daily(zipped(FRENCH_SAMPLE))
    assert list(ff.columns) == ["Mkt-RF", "SMB", "HML", "RF"]
    assert abs(ff.iloc[1]["Mkt-RF"] + 0.02) < 1e-15 and len(ff) == 2

    # Alignment: thin tickers dropped, gaps never filled, returns exact.
    idx = pd.date_range("2024-01-01", periods=6, freq="B")
    prices = pd.DataFrame({"A": [10, 11, 12, 12, 13, 14.0], "B": [5, np.nan, 5.5, 6, 6, 6.6], "C": [np.nan] * 5 + [1.0]}, index=idx)
    r, rep = rd.align_returns(prices, min_coverage=0.8)
    assert rep["dropped_tickers"] == ["C"]
    assert len(r) == 4 and abs(r["A"].iloc[0] - (12 / 10 - 1)) < 1e-15, "gap row removed, return spans it"
    assert not r.isna().any().any()

    assert "AAPL" in rd.demo_tickers() and rd.stooq_symbol("BRK.B") == "brk-b.us"
    print("real-data parser checks passed")


if __name__ == "__main__":
    main()
