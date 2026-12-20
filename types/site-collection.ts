export type CollectionZipStatus = "idle" | "processing" | "ready" | "failed";

export type ShareZipStatus = CollectionZipStatus | "notFound" | "expired" | "error";

export type CollectionManifestDocument = {
  category: "company" | "worker" | "machinery" | "attachment";
  id: string;
  entity_id: string | null;
  entity_name: string | null;
  document_type_id: string | null;
  document_type_name: string | null;
  file_name: string;
  file_path: string;
  file_size: number;
};

export type ShareDocument = { id: string; documentType: string; fileName: string };
export type ShareDocumentGroup = { id: string; name: string; documents: ShareDocument[] };

export type ShareCollectionPreview = {
  companyDocuments: ShareDocument[];
  workerDocuments: ShareDocumentGroup[];
  machineryDocuments: ShareDocumentGroup[];
  uploadedDocuments: { id: string; file_name: string }[];
};

export type ShareCollectionResult =
  | { status: "available"; name: string; zipStatus: CollectionZipStatus; preview: ShareCollectionPreview }
  | { status: "notFound" | "expired" | "error" };

export type ZipDownloadResult =
  | { success: true; url: string }
  | { success: false; status: ShareZipStatus };

export type CollectionWorker = {
  id: string;
  full_name: string;
  worker_documents: { worker_document_type_id: string; expiration_date: string | null }[];
};

export type CollectionMachine = {
  id: string;
  name: string;
  machinery_documents: {
    machinery_document_type_id: string;
    expiration_date: string | null;
  }[];
};

export type CreateCollectionInput = {
  siteId: string;
  name: string;
  expiresAt: Date;
  companyDocumentIds: string[];
  workerDocumentTypeIds: string[];
  workerIds: string[];
  machineryDocumentTypeIds: string[];
  machineIds: string[];
  attachmentsCount: number;
};

export type CreateCollectionResult =
  | { success: true; collectionId: string }
  | {
      success: false;
      error:
        | "error"
        | "errorInvalidInput"
        | "errorForbidden"
        | "errorIncompleteWorkers"
        | "errorIncompleteMachinery"
        | "errorEmpty"
        | "errorSelectionChanged"
        | "errorNoValidCompanyDocuments";
    }
  | {
      success: false;
      error: "errorNoValidWorkerDocuments" | "errorNoValidMachineDocuments";
      name: string;
    };

export type CollectionDetails = {
  name: string;
  expires_at: string;
  collection_company_documents: {
    company_documents: {
      id: string;
      file_name: string;
      company_document_types: {
        name: string;
      };
    };
  }[];
  collection_worker_document_types: {
    worker_document_types: {
      name: string;
    };
  }[];
  collection_workers: {
    workers: {
      full_name: string;
    };
  }[];
  collection_machinery_document_types: {
    machinery_document_types: { id: string; name: string };
  }[];
  collection_machines: {
    machines: { id: string; name: string };
  }[];
  collection_uploaded_documents: {
    id: string;
    file_name: string;
  }[];
};

export type CollectionRow = {
  id: string;
  name: string;
  expires_at: string;
  share_token: string;
  zip_status: CollectionZipStatus;
  documents_count: string;
};

export type GenerateCollectionZipRequest = {
  collectionId: string;
  mode?: "zip" | "preview";
};

export type CompanyDocumentRow = {
  id: string;
  file_name: string;
  file_path: string;
  file_size: number;
  document_type_name: string;
};

export type WorkerDocumentRow = {
  id: string;
  file_name: string;
  file_path: string;
  file_size: number;
  worker_name: string;
  document_type_name: string;
};
