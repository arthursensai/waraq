const ALLOWED = new Set(["http:", "https:", "mailto:"]);

/**
 * Returns the URL if it is an absolute http(s)/mailto link, otherwise "".
 * Everything else (javascript:, data:, vbscript:, file:, relative paths and
 * protocol-relative URLs) is dropped: model output must never be able to run
 * script or silently point into the app.
 */
export const safeUrl = (raw: string | undefined | null): string => {
  if (!raw) return "";
  // Control characters and whitespace are stripped by browsers inside schemes
  // ("java\tscript:"), so reject them outright.
  if (/[\u0000-\u001f\u007f\s]/.test(raw)) return "";
  try {
    const u = new URL(raw);
    return ALLOWED.has(u.protocol) ? u.toString() : "";
  } catch {
    return "";
  }
};
