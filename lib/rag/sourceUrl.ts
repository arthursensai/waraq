import { lookup as dnsLookup } from "node:dns";
import { BlockList, isIP, type LookupFunction } from "node:net";

/**
 * SSRF defence for the one outbound request the ingestion pipeline makes to a
 * URL read from the database (files.url). Layers, all enforced here:
 *
 *  1. Static URL policy (assertSafeSourceUrl): https only, no credentials, no
 *     non-default port, no IP-literal host, host must be on an allowlist, and
 *     the path must match what that host legitimately serves.
 *  2. Connect-time address policy (safeLookup): the hostname is resolved by
 *     OUR lookup function, which rejects the connection if ANY resolved
 *     address is private/loopback/link-local/etc. Because Node uses the
 *     address we return to open the socket, there is no resolve-then-connect
 *     gap for DNS rebinding.
 *  3. Redirects are never followed (see pdfDownload.ts), so there is no
 *     redirect destination to validate.
 */

export class SourceUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SourceUrlError";
  }
}

// Same hosts the upload flow already trusts (processUpload.ts).
const UPLOADTHING_HOST =
  /^(?:[a-z0-9-]+\.ufs\.sh|uploadthing\.com|(?:www\.)?utfs\.io)$/i;

export type SourceUrlPolicy = {
  /** Extra exact hostnames (lowercase), e.g. from RAG_PDF_ALLOWED_HOSTS. */
  extraHosts?: string[];
  /** Origin of the project's Supabase Storage, e.g. NEXT_PUBLIC_SUPABASE_URL. */
  supabaseUrl?: string;
  /** Ports allowed in addition to the https default. Tests only. */
  allowedPorts?: string[];
};

export const policyFromEnv = (): SourceUrlPolicy => ({
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
  extraHosts: (process.env.RAG_PDF_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean),
});

const supabaseHost = (supabaseUrl?: string): string | null => {
  if (!supabaseUrl) return null;
  try {
    return new URL(supabaseUrl).hostname.toLowerCase();
  } catch {
    return null;
  }
};

/**
 * @param key files.key for the row; for UploadThing the URL path must end in
 *            it (the same check processUpload.ts applies at upload time).
 */
export const assertSafeSourceUrl = (
  rawUrl: string,
  key: string | null,
  policy: SourceUrlPolicy = policyFromEnv(),
): URL => {
  if (typeof rawUrl !== "string" || rawUrl.length === 0 || rawUrl.length > 2048) {
    throw new SourceUrlError("Source URL is missing or too long.");
  }
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new SourceUrlError("Source URL is not a valid URL.");
  }

  if (url.protocol !== "https:") throw new SourceUrlError("Source URL must use https.");
  if (url.username || url.password) throw new SourceUrlError("Source URL must not contain credentials.");
  const allowedPorts = ["", ...(policy.allowedPorts ?? [])];
  if (!allowedPorts.includes(url.port)) throw new SourceUrlError("Source URL must use the default https port.");

  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (isIP(host) !== 0 || host.startsWith("[") || /^[0-9.]+$/.test(host)) {
    throw new SourceUrlError("Source URL must use a hostname, not an IP address.");
  }

  if (UPLOADTHING_HOST.test(host)) {
    if (!key || !url.pathname.endsWith(`/${encodeURIComponent(key)}`)) {
      throw new SourceUrlError("Source URL path does not match the stored file key.");
    }
    return url;
  }
  if (host === supabaseHost(policy.supabaseUrl)) {
    // Public, authenticated and signed object URLs; the token stays in the
    // query string untouched.
    if (!url.pathname.startsWith("/storage/v1/object/")) {
      throw new SourceUrlError("Source URL is not a Supabase Storage object URL.");
    }
    return url;
  }
  if ((policy.extraHosts ?? []).includes(host)) return url;

  throw new SourceUrlError(`Source host '${host}' is not on the allowlist.`);
};

// ---- address policy -------------------------------------------------------

const blocked = new BlockList();
const v4: [string, number][] = [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
];
for (const [net, bits] of v4) blocked.addSubnet(net, bits, "ipv4");
const v6: [string, number][] = [
  ["::", 128], ["::1", 128], ["64:ff9b::", 96],
  ["64:ff9b:1::", 48], ["100::", 64], ["2001::", 23], ["2001:db8::", 32],
  ["2002::", 16], ["fc00::", 7], ["fe80::", 10], ["fec0::", 10], ["ff00::", 8],
];
for (const [net, bits] of v6) blocked.addSubnet(net, bits, "ipv6");

/** True only for globally routable unicast addresses. */
export const isPublicIp = (address: string): boolean => {
  const family = isIP(address);
  if (family === 0) return false;
  if (family === 6) {
    // IPv4-mapped IPv6 (::ffff:a.b.c.d, in any spelling) is refused outright.
    // (Not expressed as a BlockList subnet: Node would then also match every
    // plain IPv4 address against it.) URL normalises every spelling.
    const canonical = new URL(`http://[${address}]/`).hostname;
    if (canonical.startsWith("[::ffff:")) return false;
  }
  return !blocked.check(address, family === 4 ? "ipv4" : "ipv6");
};

/**
 * Drop-in for the `lookup` option of https.request. Rejects when ANY
 * resolved address is non-public, then hands the validated address to the
 * socket layer.
 */
export const safeLookup: LookupFunction = (hostname, options, callback) => {
  const family =
    options.family === "IPv4" ? 4 : options.family === "IPv6" ? 6 : options.family;
  dnsLookup(hostname, { all: true, family, verbatim: true }, (err, addresses) => {
    if (err) return callback(err, "", 0);
    const list = addresses as { address: string; family: number }[];
    const bad = list.find((a) => !isPublicIp(a.address));
    if (list.length === 0 || bad) {
      const e: NodeJS.ErrnoException = new SourceUrlError(
        `Refusing to connect: '${hostname}' resolves to a non-public address.`,
      );
      e.code = "ESSRF";
      return callback(e, "", 0);
    }
    if (options.all) return callback(null, list);
    callback(null, list[0].address, list[0].family);
  });
};
