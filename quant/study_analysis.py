"""Pre-registered analysis for the Market City decision study (spec §10).

The participant is the unit of analysis. The primary outcome is each
participant's proportion of correct scored tasks per interface; the primary
estimate is the mean paired difference (city − conventional) with a paired
bootstrap confidence interval and a sign-flip permutation test. Everything
else is secondary and exploratory.

These functions refuse to mix data kinds: synthetic test data, pilot data and
main-study data are analysed separately, never pooled.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

REQUIRED = [
    "data_kind", "participant_id", "assignment_cell", "condition_order", "task_set",
    "task_id", "condition", "sequence", "correct", "duration_seconds", "confidence",
    "timeout", "interruption", "tlx_raw", "sus_score",
]


def load(path, expect_kind: str) -> pd.DataFrame:
    """Load an export and check it holds exactly one, expected, data kind."""
    df = pd.read_csv(path)
    missing = [c for c in REQUIRED if c not in df.columns]
    if missing:
        raise ValueError(f"Export is missing columns: {missing}")
    kinds = set(df["data_kind"].unique())
    if kinds != {expect_kind}:
        raise ValueError(f"Expected only {expect_kind!r} records, found {sorted(kinds)}; never pool data kinds.")
    dupes = df.duplicated(["participant_id", "task_id", "condition"]).sum()
    if dupes:
        raise ValueError(f"{dupes} duplicate responses; fix before analysis.")
    return df


def participant_accuracy(df: pd.DataFrame) -> pd.DataFrame:
    """One row per participant: accuracy per condition and the paired difference."""
    acc = df.pivot_table(index="participant_id", columns="condition", values="correct", aggfunc="mean")
    acc = acc.dropna()  # only participants with both conditions enter the paired analysis
    acc["difference"] = acc["city"] - acc["conventional"]
    return acc


def paired_bootstrap_ci(diff: np.ndarray, reps: int = 10_000, level: float = 0.95, seed: int = 1) -> tuple[float, float]:
    rng = np.random.default_rng(seed)
    idx = rng.integers(0, len(diff), size=(reps, len(diff)))
    means = diff[idx].mean(axis=1)
    lo, hi = np.quantile(means, [(1 - level) / 2, 1 - (1 - level) / 2])
    return float(lo), float(hi)


def sign_flip_test(diff: np.ndarray, reps: int = 20_000, seed: int = 2) -> float:
    """Two-sided paired permutation test: under H0 each difference's sign is exchangeable."""
    rng = np.random.default_rng(seed)
    observed = abs(diff.mean())
    signs = rng.choice([-1.0, 1.0], size=(reps, len(diff)))
    null = np.abs((signs * diff).mean(axis=1))
    return float((1 + (null >= observed - 1e-15).sum()) / (reps + 1))


def primary(df: pd.DataFrame) -> dict:
    acc = participant_accuracy(df)
    d = acc["difference"].to_numpy()
    sd = d.std(ddof=1) if len(d) > 1 else float("nan")
    return {
        "participants": int(len(d)),
        "mean_city": float(acc["city"].mean()),
        "mean_conventional": float(acc["conventional"].mean()),
        "mean_difference_pp": float(100 * d.mean()),
        "bootstrap_95ci_pp": tuple(100 * x for x in paired_bootstrap_ci(d)),
        "sign_flip_p": sign_flip_test(d),
        "cohens_dz": float(d.mean() / sd) if sd and sd > 0 else float("nan"),
    }


def timing(df: pd.DataFrame) -> pd.DataFrame:
    """Median time per condition, including wrong and timed-out answers, plus timeout rate."""
    per = df.groupby(["participant_id", "condition"]).agg(
        median_seconds=("duration_seconds", "median"), timeout_rate=("timeout", "mean")
    ).reset_index()
    wide = per.pivot(index="participant_id", columns="condition", values="median_seconds").dropna()
    ratio = np.log(wide["city"] / wide["conventional"])
    summary = per.groupby("condition")[["median_seconds", "timeout_rate"]].median()
    summary.loc["paired log ratio (city/conv), median", "median_seconds"] = float(np.median(ratio))
    return summary


def calibration(df: pd.DataFrame) -> pd.DataFrame:
    """Brier score (confidence − correct)² per condition; timed-out tasks have no confidence."""
    d = df.dropna(subset=["confidence"]).copy()
    d["brier"] = (d["confidence"] / 100 - d["correct"]) ** 2
    d["overconfidence"] = d["confidence"] / 100 - d["correct"]
    return d.groupby("condition")[["brier", "overconfidence"]].mean()


def surveys(df: pd.DataFrame) -> pd.DataFrame:
    per = df.groupby(["participant_id", "condition"])[["tlx_raw", "sus_score"]].first().reset_index()
    return per.groupby("condition")[["tlx_raw", "sus_score"]].describe().T


def order_and_set(df: pd.DataFrame) -> pd.DataFrame:
    """Descriptive check for sequence and task-set effects (exploratory)."""
    d = df.copy()
    d["position"] = np.where(d["condition_order"].str.split(">").str[0] == d["condition"], "first", "second")
    return d.groupby(["condition", "position", "task_set"])["correct"].agg(["mean", "count"])


def by_task(df: pd.DataFrame) -> pd.DataFrame:
    d = df.copy()
    d["task_type"] = d["task_id"].str.split("-", n=1).str[1]
    return d.pivot_table(index="task_type", columns="condition", values="correct", aggfunc="mean")
