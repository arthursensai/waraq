// One real BGE-M3 call, to confirm the live response matches the parser.
// Usage (Staging credentials in your shell, never committed):
//   CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_API_TOKEN=... node scripts/rag/cloudflare-smoke.mjs
// Prints only shapes and a few numbers, never the token. Uses ~20 tokens.
const { CLOUDFLARE_ACCOUNT_ID: id, CLOUDFLARE_API_TOKEN: token } = process.env;
if (!id || !token) throw new Error("Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN");
const res = await fetch(
  `https://api.cloudflare.com/client/v4/accounts/${id}/ai/run/@cf/baai/bge-m3`,
  {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ text: ["Wie lange dauert die Prüfung?", "كم تستغرق مدة الامتحان؟"] }),
  },
);
const body = await res.json();
console.log("HTTP", res.status, "success:", body.success, "errors:", JSON.stringify(body.errors));
console.log("result keys:", Object.keys(body.result ?? {}));
console.log("shape:", body.result?.shape, "| vectors:", body.result?.data?.length, "| dims:", body.result?.data?.[0]?.length);
const [a, b] = body.result?.data ?? [];
if (a && b) {
  const dot = a.reduce((s, x, i) => s + x * b[i], 0);
  const n = (v) => Math.sqrt(v.reduce((s, x) => s + x * x, 0));
  console.log("cross-lingual cosine (DE vs AR, same meaning):", (dot / (n(a) * n(b))).toFixed(3));
}
