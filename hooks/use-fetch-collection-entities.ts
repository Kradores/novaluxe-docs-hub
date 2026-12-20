import { useEffect, useState } from "react";

type FetchEntities<T> = (typeIds: string[], signal: AbortSignal) => Promise<T[]>;

type FetchResult<T> = {
  typeIds: string[];
  attempt: number;
  entities: T[];
  hasError: boolean;
};

// Results belong to the exact selection that produced them. Even before an
// effect runs, an earlier result cannot be used to submit a new selection.
export const useFetchCollectionEntities = <T,>(
  typeIds: string[],
  fetchEntities: FetchEntities<T>,
) => {
  const [result, setResult] = useState<FetchResult<T> | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (typeIds.length === 0) return;

    const controller = new AbortController();
    const fetchSelection = async () => {
      try {
        const entities = await fetchEntities(typeIds, controller.signal);
        if (!controller.signal.aborted) {
          setResult({ typeIds, attempt, entities, hasError: false });
        }
      } catch {
        if (!controller.signal.aborted) {
          setResult({ typeIds, attempt, entities: [], hasError: true });
        }
      }
    };

    void fetchSelection();
    return () => controller.abort();
  }, [typeIds, fetchEntities, attempt]);

  const currentResult = result?.typeIds === typeIds && result.attempt === attempt ? result : null;
  return {
    entities: currentResult?.entities ?? [],
    isLoading: typeIds.length > 0 && currentResult === null,
    hasError: currentResult?.hasError ?? false,
    retry: () => setAttempt((previous) => previous + 1),
  };
};
