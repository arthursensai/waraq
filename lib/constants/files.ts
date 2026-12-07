export const ACCEPTED_IMAGE_TYPES = [
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/svg+xml",
] as const;

export const MAX_FILE_SIZE = 5 * 1024 * 1024;

/**
 * Document (PDF) upload limits.
 *
 * PDFs go browser -> UploadThing directly (never through a Vercel Function
 * body, which is capped at ~4.5 MB), so this limit is bounded by the
 * UploadThing route config and by what the processing step can handle.
 * It is the single source of truth: the UploadThing route, the client-side
 * pre-check, the server-side re-check and the UI copy all read it.
 */
export const MAX_PDF_SIZE_MB = 50;
export const MAX_PDF_SIZE_BYTES = MAX_PDF_SIZE_MB * 1024 * 1024;
