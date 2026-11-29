/**
 * Export a small, frozen slice of the synthetic research fixture so the
 * independent Python reference (quant/reference.py) can recompute every
 * cross-checked quantity from identical inputs.
 *
 *   npm run export:fixture && python3 -I quant/reference.py
 */
import { writeFileSync } from "node:fs";
import { crosscheckInput } from "../tests/crosscheck-input";

const input = crosscheckInput();
writeFileSync(
  "data/fixtures/crosscheck-input.json",
  JSON.stringify(input, (_, v) =>
    typeof v === "number" ? Number(v.toPrecision(17)) : v,
  ) + "\n",
);
console.log(
  `Wrote ${input.tickers.length} assets × ${input.returns.length} days.`,
);
