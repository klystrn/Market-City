"use client";
import { useEffect, useRef, useState } from "react";
import { runQuantJob, type QuantRequest } from "@/workers/quant-jobs";

const workerUrl = () =>
  `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/workers/quant.js`;
let unavailable = false;

type Reply = { id: number; ok: boolean; result?: unknown; error?: string };

/**
 * Run an engine job off the main thread (spec §7: long requests are
 * cancellable). Each hook owns its own worker, so a superseded job is
 * cancelled by terminating that worker rather than left to finish, and a
 * slow job in one panel never queues behind another's. Falls back to the
 * main thread when workers or the bundle are unavailable.
 *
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
  const worker = useRef<Worker | null>(null);
  const busy = useRef<number | null>(null);
  const nextId = useRef(1);

  useEffect(
    () => () => {
      worker.current?.terminate();
      worker.current = null;
    },
    [],
  );

  useEffect(() => {
    if (!request) return;
    const id = nextId.current++;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Mark the new request as pending while the worker computes.
    setState((s) => ({ ...s, pending: true }));
    const runHere = () => {
      try {
        setState({
          result: runQuantJob(request) as T,
          pending: false,
          error: null,
        });
      } catch (e) {
        setState({ result: null, pending: false, error: (e as Error).message });
      }
    };
    if (unavailable || typeof Worker === "undefined") {
      const timer = setTimeout(runHere, 0);
      return () => clearTimeout(timer);
    }
    // Cancel a superseded job: its result could only be thrown away.
    if (busy.current !== null && worker.current) {
      worker.current.terminate();
      worker.current = null;
    }
    if (!worker.current) {
      try {
        worker.current = new Worker(workerUrl());
      } catch {
        unavailable = true;
        const timer = setTimeout(runHere, 0);
        return () => clearTimeout(timer);
      }
    }
    const w = worker.current;
    let live = true;
    w.onmessage = (e: MessageEvent<Reply>) => {
      if (!live || e.data.id !== id) return;
      busy.current = null;
      setState({
        result: e.data.ok ? (e.data.result as T) : null,
        pending: false,
        error: e.data.ok ? null : (e.data.error ?? "failed"),
      });
    };
    w.onerror = () => {
      // Missing or broken bundle: remember, and compute on the main thread.
      unavailable = true;
      busy.current = null;
      worker.current?.terminate();
      worker.current = null;
      if (live) runHere();
    };
    busy.current = id;
    w.postMessage({ id, request });
    return () => {
      live = false;
    };
  }, [request]);
  return state;
}
