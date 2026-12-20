import type { NewMachineryDocument } from "@/types/machinery";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (value: unknown): value is string =>
  typeof value === "string" && uuidPattern.test(value);

export const isCalendarDate = (value: unknown): value is string => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

export const isSafeMachineryFilename = (name: unknown): name is string =>
  typeof name === "string" &&
  name.length > 0 &&
  name.length <= 200 &&
  /^[a-zA-Z0-9._-]+$/.test(name) &&
  name !== "." &&
  name !== "..";

export const isMachineryObjectPath = (
  path: unknown,
  machineId: string,
  typeId: string,
  fileName: string,
): boolean => {
  if (typeof path !== "string" || !isUuid(machineId) || !isUuid(typeId) || !isSafeMachineryFilename(fileName)) {
    return false;
  }

  const prefix = `machinery/${machineId}/${typeId}/`;
  if (!path.startsWith(prefix)) return false;
  const objectName = path.slice(prefix.length);
  return isUuid(objectName.slice(0, 36)) && objectName.slice(36) === `-${fileName}`;
};

export const isValidMachineryDocument = (value: unknown): value is NewMachineryDocument => {
  if (!value || typeof value !== "object") return false;
  const input = value as Partial<NewMachineryDocument>;

  return (
    isUuid(input.machine_id) &&
    isUuid(input.machinery_document_type_id) &&
    isSafeMachineryFilename(input.file_name) &&
    isMachineryObjectPath(
      input.file_path,
      input.machine_id,
      input.machinery_document_type_id,
      input.file_name,
    ) &&
    typeof input.file_type === "string" &&
    input.file_type.length <= 255 &&
    typeof input.file_size === "number" &&
    Number.isSafeInteger(input.file_size) &&
    input.file_size > 0 &&
    (input.expiration_date === null || isCalendarDate(input.expiration_date))
  );
};

// Keep date-only comparisons consistent with the M1 UTC database calendar date.
export const getTodayUtc = () => new Date().toISOString().slice(0, 10);

export const compareExpirationDates = (left: string | null, right: string | null): number => {
  if (left === right) return 0;
  if (left === null) return -1;
  if (right === null) return 1;
  return left < right ? -1 : 1;
};

// The caller uses the existing sanitize() utility first. Preserve a short
// extension even for very long or non-ASCII names that sanitize to ".pdf".
export const getMachineryFileName = (sanitized: string): string => {
  const extension = sanitized.match(/\.[a-z0-9]{1,16}$/i)?.[0] ?? "";
  const base = (extension ? sanitized.slice(0, -extension.length) : sanitized)
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 200 - extension.length);
  const name = `${base || "document"}${extension}`;
  return isSafeMachineryFilename(name) ? name : "document";
};
