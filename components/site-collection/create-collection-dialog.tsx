"use client";

import {
  Dispatch,
  memo,
  SetStateAction,
  useCallback,
  useMemo,
  useReducer,
  useState,
  useTransition,
} from "react";
import { AlertCircle, AlertTriangle } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { DialogTrigger } from "@radix-ui/react-dialog";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { DatePicker } from "@/components/date-picker";
import { handleErrorToast, toggle } from "@/lib/utils";
import { CollectionWorker } from "@/types/site-collection";
import useFetchWorkers from "@/hooks/use-fetch-workers";
import useFetchMachines from "@/hooks/use-fetch-machines";
import { getValidSelectedIds } from "@/lib/collection-selection";
import { Spinner } from "@/components/ui/spinner";
import { useRouter } from "@/config/i18n/navigation";
import { useConcurrentCollectionUpload } from "@/hooks/use-concurrent-collection-upload";
import { createCollection } from "@/app/[locale]/construction-site/[id]/actions";

import { CollectionUpload } from "./collection-upload";
import MachinesTabContent from "./machines-tab-content";
import { ExpiredDocumentStatusBadge } from "../document-status-badge";

type CreateCollectionDialogProps = {
  siteId: string;
  companyDocuments: {
    id: string;
    file_name: string;
    expiration_date: string | null;
    company_document_types: { id: string; name: string };
  }[];
  workerDocumentTypes: { id: string; name: string }[];
  machineryDocumentTypes: { id: string; name: string }[];
};

export type FileWithProgress = {
  file: File;
  progress: number;
};

const CreateCollectionDialog = memo(
  ({
    siteId,
    companyDocuments,
    workerDocumentTypes,
    machineryDocumentTypes,
  }: CreateCollectionDialogProps) => {
    const router = useRouter();
    const t = useTranslations("constructionSiteDetail.create");
    const [open, setOpen] = useState(false);
    const [pending, startTransition] = useTransition();
    const [name, setName] = useState("");
    const [expiresAt, setExpiresAt] = useState<Date | undefined>(
      defaultExpirationDate,
    );
    const [companyDocIds, setCompanyDocIds] = useState<string[]>([]);
    const [workerDocTypeIds, setWorkerDocTypeIds] = useState<string[]>([]);
    const [workerIds, setWorkerIds] = useState<string[]>([]);
    const [machineryDocTypeIds, setMachineryDocTypeIds] = useState<string[]>([]);
    const [machineIds, setMachineIds] = useState<string[]>([]);
    const [attachments, dispatch] = useReducer(
      attachmentsReducer,
      new Map<string, FileWithProgress>(),
    );

    const workerSelection = useFetchWorkers(workerDocTypeIds);
    const machineSelection = useFetchMachines(machineryDocTypeIds);
    const { workers } = workerSelection;
    const { machines } = machineSelection;
    const { uploadAll } = useConcurrentCollectionUpload();

    const validSelectedWorkerIds = useMemo(
      () => getValidSelectedIds(workers, workerIds),
      [workers, workerIds],
    );
    const validSelectedMachineIds = useMemo(
      () => getValidSelectedIds(machines, machineIds),
      [machines, machineIds],
    );

    const hasContent =
      companyDocIds.length > 0 ||
      validSelectedWorkerIds.length > 0 ||
      validSelectedMachineIds.length > 0 ||
      attachments.size > 0;

    const incompleteWorkers = workerDocTypeIds.length > 0 && validSelectedWorkerIds.length === 0;
    const incompleteMachinery = machineryDocTypeIds.length > 0 && validSelectedMachineIds.length === 0;
    const isLoading = workerSelection.isLoading || machineSelection.isLoading;
    const hasSelectionError = workerSelection.hasError || machineSelection.hasError;

    const canCreate = Boolean(
      name.trim() && expiresAt && hasContent && !pending && !isLoading &&
      !hasSelectionError && !incompleteWorkers && !incompleteMachinery,
    );

    const handleToggleWorkerType = (id: string) => {
      setWorkerDocTypeIds((previous) => toggle(previous, id));
      setWorkerIds([]);
    };

    const handleToggleMachineryType = (id: string) => {
      setMachineryDocTypeIds((previous) => toggle(previous, id));
      setMachineIds([]);
    };

    const handleOpenChange = (nextOpen: boolean) => {
      if (!pending) setOpen(nextOpen);
    };

    const handleCreate = () => {
      if (!canCreate || !expiresAt) return;
      startTransition(async () => {
        try {
          const result = await createCollection({
            siteId,
            name,
            expiresAt,
            companyDocumentIds: companyDocIds,
            workerDocumentTypeIds: workerDocTypeIds,
            workerIds: validSelectedWorkerIds,
            machineryDocumentTypeIds: machineryDocTypeIds,
            machineIds: validSelectedMachineIds,
            attachmentsCount: attachments.size,
          });

          if (!result.success) {
            toast.error("name" in result ? t(result.error, { name: result.name }) : t(result.error));
            return;
          }

          await uploadAll({
            collectionId: result.collectionId,
            attachments,
            dispatch,
            concurrency: 3,
          });

          setOpen(false);
          setName("");
          setExpiresAt(defaultExpirationDate());
          setCompanyDocIds([]);
          setWorkerDocTypeIds([]);
          setWorkerIds([]);
          setMachineryDocTypeIds([]);
          setMachineIds([]);
          dispatch({ type: "RESET" });
          router.refresh();
          toast.success(t("success"));
        } catch (error) {
          handleErrorToast(error);
        }
      });
    };

    return (
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogTrigger asChild>
          <Button onClick={() => setOpen(true)}>{t("openDialogLabel")}</Button>
        </DialogTrigger>
        <DialogContent className="flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] min-w-0 flex-col overflow-hidden sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t("title")}</DialogTitle>
          </DialogHeader>
          <DialogDescription className="text-sm text-muted-foreground">
            {t("description")}
          </DialogDescription>

          <div className="grid grid-cols-2 gap-3">
            <Input
              disabled={pending}
              aria-label={t("placeholder")}
              placeholder={t("placeholder")}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <DatePicker
              value={expiresAt}
              onValueChange={(date) => { if (!pending) setExpiresAt(date); }}
            />
          </div>

          <Tabs className="min-w-0 min-h-0" defaultValue="company">
            <TabsList className="grid h-auto w-full shrink-0 grid-cols-2 gap-1 sm:grid-cols-3">
              <TabsTrigger className="min-w-0 whitespace-normal" value="company">
                {t("tabs.company.trigger")}
              </TabsTrigger>
              <TabsTrigger className="min-w-0 whitespace-normal" value="types">
                {t("tabs.types.trigger")}
              </TabsTrigger>
              <TabsTrigger className="min-w-0 whitespace-normal" value="workers">
                {t("tabs.workers.trigger")}
                {validSelectedWorkerIds.length > 0 && (
                  <Badge className="ml-1 h-5 px-1.5">
                    {validSelectedWorkerIds.length}
                  </Badge>
                )}
              </TabsTrigger>
              <TabsTrigger className="min-w-0 whitespace-normal" value="machineryTypes">
                {t("tabs.machineryTypes.trigger")}
              </TabsTrigger>
              <TabsTrigger className="min-w-0 whitespace-normal" value="machines">
                {t("tabs.machines.trigger")}
                {validSelectedMachineIds.length > 0 && (
                  <Badge className="ml-1 h-5 px-1.5">
                    {validSelectedMachineIds.length}
                  </Badge>
                )}
              </TabsTrigger>
              <TabsTrigger className="min-w-0 gap-1 whitespace-normal" value="attachments">
                {t("tabs.attachments.trigger")}
                {attachments.size > 0 && (
                  <Badge className="ml-1 h-5 px-1.5" variant="secondary">
                    {attachments.size}
                  </Badge>
                )}
              </TabsTrigger>
            </TabsList>

            <TabsContent className="w-full min-w-0 min-h-0 max-h-90 overflow-y-auto" value="company">
              {companyDocuments.map((doc) => (
                <label
                  key={doc.id}
                  className="flex items-center gap-3 p-2 rounded hover:bg-muted cursor-pointer"
                >
                  <Checkbox
                    checked={companyDocIds.includes(doc.id)}
                    disabled={pending}
                    onCheckedChange={() =>
                      setCompanyDocIds((p) => toggle(p, doc.id))
                    }
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium break-words">
                      {doc.company_document_types.name}
                    </p>
                    <p className="truncate text-xs text-muted-foreground" title={doc.file_name}>
                      {doc.file_name}
                    </p>
                  </div>
                  <div className="ml-auto">
                    <ExpiredDocumentStatusBadge expirationDate={doc.expiration_date} />
                  </div>
                </label>
              ))}
            </TabsContent>

            <TabsContent className="w-full min-w-0 min-h-0 max-h-90 overflow-y-auto" value="types">
              {workerDocumentTypes.map((type) => (
                <label
                  key={type.id}
                  className="flex items-center gap-3 p-2 rounded hover:bg-muted cursor-pointer"
                >
                  <Checkbox
                    checked={workerDocTypeIds.includes(type.id)}
                    disabled={pending}
                    onCheckedChange={() => handleToggleWorkerType(type.id)}
                  />
                  <span className="text-sm">{type.name}</span>
                </label>
              ))}
            </TabsContent>

            <TabsContent className="w-full min-w-0 min-h-0 max-h-90 overflow-y-auto" value="workers">
              {workerSelection.isLoading ? (
                <div className="flex justify-center p-2" role="status">
                  <Spinner className="w-4 h-4" />
                </div>
              ) : workerSelection.hasError ? (
                <div className="space-y-2 p-2 text-sm" role="alert">
                  <p className="text-destructive">{t("tabs.workers.loadError")}</p>
                  <Button variant="outline" onClick={workerSelection.retry}>{t("retry")}</Button>
                </div>
              ) : workers.length === 0 ? (
                <p className="p-2 text-sm text-muted-foreground">
                  {t(workerDocTypeIds.length === 0 ? "tabs.workers.selectTypes" : "tabs.workers.noWorkers")}
                </p>
              ) : (
                <WorkersTabContent
                  setWorkerIds={setWorkerIds}
                  validSelectedWorkerIds={validSelectedWorkerIds}
                  workerDocTypeIds={workerDocTypeIds}
                  workers={workers}
                  disabled={pending}
                />
              )}
            </TabsContent>

            <TabsContent className="w-full min-w-0 min-h-0 max-h-90 overflow-y-auto" value="machineryTypes">
              {machineryDocumentTypes.length === 0 && (
                <p className="p-2 text-sm text-muted-foreground">{t("tabs.machineryTypes.noTypes")}</p>
              )}
              {machineryDocumentTypes.map((type) => (
                <label
                  key={type.id}
                  className="flex items-center gap-3 rounded p-2 hover:bg-muted cursor-pointer"
                >
                  <Checkbox
                    checked={machineryDocTypeIds.includes(type.id)}
                    disabled={pending}
                    onCheckedChange={() => handleToggleMachineryType(type.id)}
                  />
                  <span className="min-w-0 break-words text-sm">{type.name}</span>
                </label>
              ))}
            </TabsContent>

            <TabsContent className="w-full min-w-0 min-h-0 max-h-90 overflow-y-auto" value="machines">
              {machineSelection.isLoading ? (
                <div className="flex justify-center p-2" role="status">
                  <Spinner className="w-4 h-4" />
                </div>
              ) : machineSelection.hasError ? (
                <div className="space-y-2 p-2 text-sm" role="alert">
                  <p className="text-destructive">{t("tabs.machines.loadError")}</p>
                  <Button variant="outline" onClick={machineSelection.retry}>{t("retry")}</Button>
                </div>
              ) : (
                <MachinesTabContent
                  machines={machines}
                  selectedTypeIds={machineryDocTypeIds}
                  selectedMachineIds={validSelectedMachineIds}
                  onToggleMachine={(id) => setMachineIds((previous) => toggle(previous, id))}
                  disabled={pending}
                />
              )}
            </TabsContent>

            <TabsContent className="w-full min-w-0 min-h-0 gap-3 data-[state=active]:flex data-[state=active]:flex-col" value="attachments">
              <CollectionUpload attachments={attachments} dispatch={dispatch} disabled={pending} />
            </TabsContent>
          </Tabs>

          {!isLoading && !hasSelectionError && (incompleteWorkers || incompleteMachinery) && (
            <p className="text-xs text-muted-foreground" role="status">
              {t(incompleteWorkers ? "errorIncompleteWorkers" : "errorIncompleteMachinery")}
            </p>
          )}
          <Button
            disabled={!canCreate}
            onClick={handleCreate}
          >
            {pending ? <Spinner /> : t("submit")}
          </Button>
        </DialogContent>
      </Dialog>
    );
  },
);

CreateCollectionDialog.displayName = "CreateCollectionDialog";

function defaultExpirationDate() {
  const date = new Date();
  date.setDate(date.getDate() + 2);

  return date;
}

type WorkersTabContentProps = {
  workers: CollectionWorker[];
  setWorkerIds: Dispatch<SetStateAction<string[]>>;
  workerDocTypeIds: string[];
  validSelectedWorkerIds: string[];
  disabled: boolean;
};

const WorkersTabContent = memo(
  ({
    workers,
    setWorkerIds,
    workerDocTypeIds,
    validSelectedWorkerIds,
    disabled,
  }: WorkersTabContentProps) => {
    const t = useTranslations("constructionSiteDetail.create");
    const workerMissingCount = useCallback(
      (worker: CollectionWorker) => {
        const owned = worker.worker_documents.map(
          (d) => d.worker_document_type_id,
        );
        return workerDocTypeIds.filter((id) => !owned.includes(id)).length;
      },
      [workerDocTypeIds],
    );

    const workerDocumentsExpiredCount = useCallback(
      (worker: CollectionWorker) => {
        const expired = worker.worker_documents
          .filter((d) => d.expiration_date !== null)
          .filter((d) => new Date(d.expiration_date!) < new Date())
          .length;
        return expired;
      },
      []
    );

    return (
      <>
        {workers.map((worker) => {
          const missing = workerMissingCount(worker);
          const expired = workerDocumentsExpiredCount(worker);

          return (
            <label
              key={worker.id}
              className="flex flex-wrap items-center gap-3 p-2 rounded hover:bg-muted cursor-pointer"
            >
              <Checkbox
                checked={validSelectedWorkerIds.includes(worker.id)}
                disabled={disabled}
                onCheckedChange={() =>
                  setWorkerIds((p) => toggle(p, worker.id))
                }
              />
              <span className="min-w-0 flex-1 break-words text-sm">{worker.full_name}</span>

              {workerDocTypeIds.length > 0 && missing > 0 && (
                <span className="text-xs text-amber-500 flex items-center gap-1">
                  <AlertCircle className="h-4 w-4" />
                  {t("tabs.workers.missing", { count: missing })}
                </span>
              )}
              {expired > 0 && (
                <span className="text-xs text-destructive flex items-center gap-1">
                  <AlertTriangle className="h-4 w-4" />
                  {t("tabs.workers.expired", { count: expired })}
                </span>
              )}
            </label>
          );
        })}
      </>
    );
  },
);

WorkersTabContent.displayName = "WorkersTabContent";

type AttachmentsState = Map<string, FileWithProgress>;

export type AttachmentsAction =
  | { type: "SET_PROGRESS"; payload: { key: string; progress: number } }
  | { type: "NEW_ATTACHMENT"; payload: File }
  | { type: "REMOVE_ATTACHMENT"; payload: string }
  | { type: "RESET" };

function attachmentsReducer(
  state: AttachmentsState,
  action: AttachmentsAction,
): AttachmentsState {
  switch (action.type) {
    case "NEW_ATTACHMENT": {
      const newState = new Map(state);
      newState.set(self.crypto.randomUUID(), {
        file: action.payload,
        progress: 0,
      });
      return newState;
    }

    case "REMOVE_ATTACHMENT": {
      const newState = new Map(state);
      newState.delete(action.payload);
      return newState;
    }

    case "SET_PROGRESS": {
      const item = state.get(action.payload.key);
      if (!item) return state;

      const newState = new Map(state);
      newState.set(action.payload.key, {
        ...item,
        progress: action.payload.progress,
      });
      return newState;
    }
    case "RESET": {
      return new Map();
    }

    default:
      return state;
  }
}

export default CreateCollectionDialog;
