import { createSupabaseBrowserClient } from "@/integrations/supabase/client";
import type { CollectionMachine } from "@/types/site-collection";

import { useFetchCollectionEntities } from "./use-fetch-collection-entities";

const fetchMachines = async (typeIds: string[], signal: AbortSignal): Promise<CollectionMachine[]> => {
  const supabase = createSupabaseBrowserClient();
  const { data, error } = await supabase
    .from("machines")
    .select<string, CollectionMachine>(
      "id, name, machinery_documents!inner(machinery_document_type_id, expiration_date)",
    )
    .in("machinery_documents.machinery_document_type_id", typeIds)
    .order("name")
    .order("id")
    .abortSignal(signal);

  if (error) throw error;
  return data ?? [];
};

export default function useFetchMachines(machineryDocTypeIds: string[]) {
  const { entities, ...state } = useFetchCollectionEntities(machineryDocTypeIds, fetchMachines);
  return { machines: entities, ...state };
}
