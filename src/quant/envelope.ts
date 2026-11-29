/**
 * The response envelope every analytical engine returns (spec §7). The city
 * and the conventional views read the same envelope, so both always show the
 * same validated numbers with the same provenance.
 */
export type DataKind =
  "observed" | "historical" | "simulated" | "synthetic" | "estimated";

export interface ModelResult<T> {
  model: string;
  model_version: string;
  data_kind: DataKind;
  dataset_version: string;
  as_of: string;
  parameters: Record<string, unknown>;
  units: Record<string, string>;
  warnings: string[];
  valid: boolean;
  seed?: number;
  results: T;
}

export function envelope<T>(
  partial: Omit<ModelResult<T>, "warnings" | "valid"> & {
    warnings?: string[];
    valid?: boolean;
  },
): ModelResult<T> {
  return { warnings: [], valid: true, ...partial };
}
