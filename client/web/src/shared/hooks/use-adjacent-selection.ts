import { useCallback } from "react";

/** Previous/next navigation over a list for a detail panel's arrows. */
export function useAdjacentSelection<T extends { id: string }>(
  items: T[],
  selectedId: string | null,
  select: (id: string) => void,
) {
  const index = items.findIndex((item) => item.id === selectedId);
  const canPrevious = index > 0;
  const canNext = index !== -1 && index < items.length - 1;

  const onPrevious = useCallback(() => {
    if (canPrevious) select(items[index - 1].id);
  }, [canPrevious, items, index, select]);

  const onNext = useCallback(() => {
    if (canNext) select(items[index + 1].id);
  }, [canNext, items, index, select]);

  return { canPrevious, canNext, onPrevious, onNext };
}
