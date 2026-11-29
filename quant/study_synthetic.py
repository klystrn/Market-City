"""Generate SYNTHETIC study responses to test the analysis before recruitment.

    python3 -I quant/study_synthetic.py [--effect 0.0] [--n 24] [--seed 7]

Writes data/fixtures/study-synthetic.csv in the export schema with
data_kind = "synthetic". These rows are invented to exercise the pipeline:
they are not participants, carry no evidence, and must never be merged with
pilot or main-study exports (quant/study_analysis.load refuses mixtures).

Default effect is 0 (no true difference), so a well-behaved analysis should
usually find none. Set --effect to check that a planted difference is
recovered.
"""
from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
TASKS = ["market-overview", "largest-mover", "portfolio", "correlation", "simulation", "uncertainty"]
CELLS = [
    (("city", "conventional"), ("A", "B")),
    (("city", "conventional"), ("B", "A")),
    (("conventional", "city"), ("A", "B")),
    (("conventional", "city"), ("B", "A")),
]


def generate(n: int, effect: float, seed: int) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    rows = []
    for p in range(n):
        order, sets = CELLS[p % 4]
        ability = rng.normal(0, 0.8)  # participant random intercept (logit scale)
        familiarity = int(rng.integers(1, 6))
        speed = rng.lognormal(3.2, 0.3)
        tlx = {c: float(np.clip(rng.normal(45, 15), 0, 100)) for c in order}
        sus = {c: float(np.clip(round(rng.normal(68, 12) / 2.5) * 2.5, 0, 100)) for c in order}
        for k, (cond, tset) in enumerate(zip(order, sets)):
            for s, task in enumerate(TASKS):
                logit = 1.0 + ability + (effect if cond == "city" else 0.0) + 0.15 * k  # small practice effect
                correct = rng.random() < 1 / (1 + np.exp(-logit))
                duration = float(min(120, rng.lognormal(np.log(speed), 0.35)))
                timeout = duration >= 120
                conf = None if timeout else float(np.clip(round(rng.normal(70 if correct else 55, 15) / 5) * 5, 0, 100))
                rows.append({
                    "data_kind": "synthetic",
                    "participant_id": f"SYN-{p:03d}",
                    "assignment_cell": p % 4,
                    "condition_order": ">".join(order),
                    "task_set": tset,
                    "task_id": f"{tset}-{task}",
                    "condition": cond,
                    "sequence": s + 1,
                    "dataset_version": "synthetic-factor-v1+demo-2026-09-08",
                    "task_bank_version": "task-bank-1",
                    "scoring_version": "scoring-1",
                    "answer_code": "synthetic",
                    "correct": int(correct and not timeout),
                    "duration_seconds": round(duration, 3),
                    "confidence": conf,
                    "timeout": int(timeout),
                    "interruption": 0,
                    "finance_familiarity": familiarity,
                    "device_category": "laptop",
                    "tlx_raw": round(tlx[cond], 2),
                    "sus_score": sus[cond],
                    "preference": rng.choice(["city", "conventional", "none"]),
                })
    return pd.DataFrame(rows)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=24)
    ap.add_argument("--effect", type=float, default=0.0, help="logit-scale city effect planted in the synthetic data")
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--out", default=str(ROOT / "data/fixtures/study-synthetic.csv"))
    a = ap.parse_args()
    df = generate(a.n, a.effect, a.seed)
    df.to_csv(a.out, index=False)
    print(f"Wrote {len(df)} SYNTHETIC rows for {a.n} invented participants to {a.out}")


if __name__ == "__main__":
    main()
