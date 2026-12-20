export type MachineryDocumentType = {
  id: string;
  name: string;
  created_at: string;
};

export type Machine = {
  id: string;
  name: string;
  created_at: string;
};

export type MachineListItem = Machine & {
  document_count: number;
};

export type NewMachineryDocument = {
  machine_id: string;
  machinery_document_type_id: string;
  file_name: string;
  file_path: string;
  file_type: string;
  file_size: number;
  expiration_date: string | null;
};

export type MachineryDocument = Omit<NewMachineryDocument, "file_type"> & {
  id: string;
  file_type: string | null;
  created_at: string;
  machinery_document_types: { id: string; name: string };
};

export type MachineWithDocuments = Machine & {
  machinery_documents: MachineryDocument[];
};
