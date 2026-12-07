import { MAX_PDF_SIZE_BYTES, MAX_PDF_SIZE_MB } from "@/lib/constants/files";

/** Client-side pre-check so obvious problems fail before any bytes move. */
export const validatePdfFile = (file: File): string | null => {
  const looksLikePdf =
    file.type === "application/pdf" || /\.pdf$/i.test(file.name);

  if (!looksLikePdf) return "Only PDF files are allowed.";
  if (file.size === 0) return "This file is empty.";
  if (file.size > MAX_PDF_SIZE_BYTES)
    return `This PDF is too large. The maximum size is ${MAX_PDF_SIZE_MB}MB.`;

  return null;
};

/** Maps SDK / network / server errors to something a reader can act on. */
export const toUploadErrorMessage = (err: unknown): string => {
  const raw = err instanceof Error ? err.message : "";
  const message = raw.toLowerCase();

  if (!raw) return "Something went wrong while uploading. Please try again.";
  if (message.includes("unauthorized") || message.includes("session"))
    return "Your session expired. Please sign in again.";
  if (
    message.includes("too large") ||
    message.includes("exceeds") ||
    message.includes("filesize") ||
    message.includes("file size") ||
    message.includes("max size")
  )
    return `This PDF is too large. The maximum size is ${MAX_PDF_SIZE_MB}MB.`;
  if (
    message.includes("failed to fetch") ||
    message.includes("networkerror") ||
    message.includes("network request failed") ||
    message.includes("load failed")
  )
    return "Network problem while uploading. Check your connection and try again.";

  return raw;
};
