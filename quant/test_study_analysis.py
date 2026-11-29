"""Checks for the study analysis pipeline, on synthetic data only.

    python3 -I quant/test_study_analysis.py
"""
import sys
import tempfile
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import study_analysis as sa  # noqa: E402
from study_synthetic import generate  # noqa: E402


def main() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        p = Path(tmp) / "s.csv"
        null = generate(24, 0.0, 7)
        null.to_csv(p, index=False)
        df = sa.load(p, "synthetic")
        r = sa.primary(df)
        assert r["participants"] == 24
        lo, hi = r["bootstrap_95ci_pp"]
        assert lo < r["mean_difference_pp"] < hi
        assert 0 < r["sign_flip_p"] <= 1

        # A large planted effect should be recovered.
        big = generate(60, 2.0, 3)
        big.to_csv(p, index=False)
        rb = sa.primary(sa.load(p, "synthetic"))
        assert rb["mean_difference_pp"] > 0 and rb["bootstrap_95ci_pp"][0] > 0 and rb["sign_flip_p"] < 0.01

        # Mixing kinds is refused; duplicates are refused.
        mixed = null.copy()
        mixed.loc[0, "data_kind"] = "main"
        mixed.to_csv(p, index=False)
        try:
            sa.load(p, "synthetic")
            raise AssertionError("mixed kinds accepted")
        except ValueError:
            pass
        dup = np.concatenate([null.values, null.values[:1]])
        null.__class__(dup, columns=null.columns).to_csv(p, index=False)
        try:
            sa.load(p, "synthetic")
            raise AssertionError("duplicates accepted")
        except ValueError:
            pass

        # Sign-flip test on a hand example: all differences equal and positive.
        assert sa.sign_flip_test(np.full(10, 0.1), reps=5000) < 0.01
        for f in (sa.timing, sa.calibration, sa.surveys, sa.order_and_set, sa.by_task):
            assert len(f(df)) > 0
    print("study analysis checks passed")


if __name__ == "__main__":
    main()
