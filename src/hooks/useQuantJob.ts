"use client";
import { useEffect, useRef, useState } from "react";
import { runQuantJob, type QuantRequest } from "@/workers/quant-jobs";

let shared: Worker | null = null;
let failed = false;
let nextId = 1;
const pending = new Map<
  number,
  (m: { ok: boolean; result?: unknown; error?: string }) => void
>();

function worker(): Worker | null {
  if (failed || typeof Worker === "undefined") return null;
  if (!shared) {
    try {
      shared = new Worker(
        `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/workers/quant.js`,
      );
      shared.onmessage = (e) => {
        pending.get(e.data.id)?.(e.data);
        pending.delete(e.data.id);
      };
      shared.onerror = () => {
        // Fall back to the main thread if the bundle is missing or fails.
        failed = true;
        shared = null;
        for (const resolve of pending.values())
          resolve({ ok: false, error: "worker-unavailable" });
        pending.clear();
      };
    } catch {
      failed = true;
      return null;
    }
  }
  return shared;
}

/**
 * Run an engine job off the main thread. Returns the latest result for the
 * latest request; stale responses (from an earlier request) are discarded.
 * `request` must be memoised by the caller; null skips the job.
 */
export function useQuantJob<T>(request: QuantRequest | null): {
  result: T | null;
  pending: boolean;
  error: string | null;
} {
  const [state, setState] = useState<{
    result: T | null;
    pending: boolean;
    error: string | null;
  }>({ result: null, pending: !!request, error: null });
  const latest = useRef(0);
  useEffect(() => {
    if (!request) return;
    const id = nextId++;
    latest.current = id;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Mark the new request as pending while the worker computes.
    setState((s) => ({ ...s, pending: true }));
    const finish = (m: { ok: boolean; result?: unknown; error?: string }) => {
      if (latest.current !== id) return; // a newer request superseded this one
      if (!m.ok && m.error === "worker-unavailable") {
        try {
          setState({
            result: runQuantJob(request) as T,
            pending: false,
            error: null,
          });
        } catch (e) {
          setState({
            result: null,
            pending: false,
            error: (e as Error).message,
          });
        }
        return;
      }
      setState({
        result: m.ok ? (m.result as T) : null,
        pending: false,
        error: m.ok ? null : (m.error ?? "failed"),
      });
    };
    const w = worker();
    if (!w) {
      const timer = setTimeout(
        () => finish({ ok: false, error: "worker-unavailable" }),
        0,
      );
      return () => clearTimeout(timer);
    }
    pending.set(id, finish);
    w.postMessage({ id, request });
    return () => {
      pending.delete(id);
    };
  }, [request]);
  return state;
}
