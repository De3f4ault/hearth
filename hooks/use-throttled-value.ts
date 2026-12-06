"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Throttles rapid updates while `isStreaming` is true and flushes
 * synchronously to the latest `value` the moment `isStreaming` becomes false.
 */
export function useThrottledValue<T>(
  value: T,
  delayMs: number,
  isStreaming: boolean
): T {
  const [throttled, setThrottled] = useState(value);
  const latestRef = useRef(value);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    latestRef.current = value;

    if (!isStreaming) {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      return;
    }

    if (timerRef.current) return;
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setThrottled(latestRef.current);
    }, delayMs);
  }, [value, delayMs, isStreaming]);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  return isStreaming ? throttled : value;
}
