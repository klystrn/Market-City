/**
 * Web Worker for the slow analytical engines, so dragging a control never
 * freezes the page. Bundled by esbuild to public/workers/quant.js
 * (`npm run build:worker`, run before dev and build) because this project's
 * Turbopack static export does not compile `new Worker(new URL(...))`.
 * The engines are the same modules the main thread and tests use.
 */
import { runQuantJob, type QuantRequest } from "./quant-jobs";

const scope = self as unknown as {
  onmessage:
    ((e: MessageEvent<{ id: number; request: QuantRequest }>) => void) | null;
  postMessage: (m: unknown) => void;
};
scope.onmessage = (e) => {
  const { id, request } = e.data;
  try {
    scope.postMessage({ id, ok: true, result: runQuantJob(request) });
  } catch (err) {
    scope.postMessage({ id, ok: false, error: (err as Error).message });
  }
};
