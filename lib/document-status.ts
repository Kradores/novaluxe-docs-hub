export type DocumentStatus = "active" | "expired" | "noExpiration";

export const getDocumentStatus = (
  expirationDate: string | null,
): DocumentStatus => {
  if (!expirationDate) return "noExpiration";

  return new Date(expirationDate) >= new Date() ? "active" : "expired";
};

// Calendar dates are valid through the entire reference date.
export const getCalendarDocumentStatus = (
  expirationDate: string | null,
  referenceDate: string,
): DocumentStatus => {
  if (!expirationDate) return "noExpiration";
  return expirationDate >= referenceDate ? "active" : "expired";
};
