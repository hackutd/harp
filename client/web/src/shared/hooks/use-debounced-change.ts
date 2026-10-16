import { useEffect, useRef } from "react";

/**
 * Calls onChange with value once it has stopped changing for delay ms. Never
 * fires on mount, so a page's initial fetch is not doubled.
 */
export function useDebouncedChange<T>(
  value: T,
  delay: number,
  onChange: (value: T) => void,
) {
  // Latest callback, so an inline onChange does not restart the timer.
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });
  const isFirstRender = useRef(true);

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    const timer = setTimeout(() => onChangeRef.current(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
}
