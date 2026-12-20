"use server";

import { createSupabaseAdminClient } from "@/integrations/supabase/admin";
import { isUuid } from "@/lib/machinery-documents";
import { buildSharePreview } from "@/lib/share-collection";
import type {
  CollectionManifestDocument,
  CollectionZipStatus,
  ShareCollectionResult,
  ShareZipStatus,
  ZipDownloadResult,
} from "@/types/site-collection";

type SharedCollection = {
  id: string;
  name: string;
  expires_at: string;
  zip_status: CollectionZipStatus;
  zip_path: string | null;
};

type ShareLookup =
  | { status: "available"; collection: SharedCollection }
  | { status: "notFound" | "expired" | "error" };

// The unguessable share token is the authorization credential. Never accept
// a collection ID or storage path from a public caller. Do not widen table RLS.
const findSharedCollection = async (token: string): Promise<ShareLookup> => {
  if (!isUuid(token)) return { status: "notFound" };

  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("document_collections")
    .select<string, SharedCollection>("id, name, expires_at, zip_status, zip_path")
    .eq("share_token", token)
    .maybeSingle();

  if (error) return { status: "error" };
  if (!data) return { status: "notFound" };

  const expiry = Date.parse(data.expires_at);
  if (!Number.isFinite(expiry)) return { status: "error" };
  if (expiry <= Date.now()) return { status: "expired" };
  return { status: "available", collection: data };
};

const getCollectionZipStatus = (collection: SharedCollection): CollectionZipStatus => {
  if (collection.zip_status === "ready" && collection.zip_path !== `collections/${collection.id}.zip`) {
    return "failed";
  }
  return collection.zip_status;
};

export const getZipStatus = async (token: string): Promise<ShareZipStatus> => {
  try {
    const result = await findSharedCollection(token);
    return result.status === "available" ? getCollectionZipStatus(result.collection) : result.status;
  } catch {
    return "error";
  }
};

export const getCollectionPreview = async (token: string): Promise<ShareCollectionResult> => {
  try {
    const result = await findSharedCollection(token);
    if (result.status !== "available") return result;

    const { collection } = result;
    const supabase = createSupabaseAdminClient();
    const { data, error } = await supabase.rpc("get_collection_document_manifest", {
      p_collection_id: collection.id,
    });
    if (error || !Array.isArray(data)) return { status: "error" };
    if (Date.parse(collection.expires_at) <= Date.now()) return { status: "expired" };

    return {
      status: "available",
      name: collection.name,
      zipStatus: getCollectionZipStatus(collection),
      preview: buildSharePreview(data as CollectionManifestDocument[]),
    };
  } catch {
    return { status: "error" };
  }
};

export const getZipDownloadUrl = async (token: string): Promise<ZipDownloadResult> => {
  try {
    const result = await findSharedCollection(token);
    if (result.status !== "available") return { success: false, status: result.status };

    const { collection } = result;
    const status = getCollectionZipStatus(collection);
    if (status !== "ready") return { success: false, status };

    // Do not allow a freshly signed URL to outlive the collection's expiry.
    const expiresIn = Math.min(600, Math.floor((Date.parse(collection.expires_at) - Date.now()) / 1000));
    if (expiresIn < 1) return { success: false, status: "expired" };

    const supabase = createSupabaseAdminClient();
    const { data, error } = await supabase.storage
      .from("documents")
      .createSignedUrl(`collections/${collection.id}.zip`, expiresIn, { download: true });

    if (error || !data) return { success: false, status: "error" };
    if (Date.parse(collection.expires_at) <= Date.now()) return { success: false, status: "expired" };

    return {
      success: true,
      url: data.signedUrl.replace(process.env.SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_URL!),
    };
  } catch {
    return { success: false, status: "error" };
  }
};
