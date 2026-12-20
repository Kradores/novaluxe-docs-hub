import { createSupabaseBrowserClient } from "@/integrations/supabase/client";
import type { CollectionWorker } from "@/types/site-collection";

import { useFetchCollectionEntities } from "./use-fetch-collection-entities";

const fetchWorkers = async (typeIds: string[], signal: AbortSignal): Promise<CollectionWorker[]> => {
  const supabase = createSupabaseBrowserClient();
  const { data, error } = await supabase
    .from("workers")
    .select<string, CollectionWorker>(
      "id, full_name, worker_documents!inner(worker_document_type_id, expiration_date)",
    )
    .in("worker_documents.worker_document_type_id", typeIds)
    .eq("status", "active")
    .order("full_name")
    .order("id")
    .abortSignal(signal);

  if (error) throw error;
  return data ?? [];
};

export default function useFetchWorkers(workerDocTypeIds: string[]) {
  const { entities, ...state } = useFetchCollectionEntities(workerDocTypeIds, fetchWorkers);
  return { workers: entities, ...state };
}
