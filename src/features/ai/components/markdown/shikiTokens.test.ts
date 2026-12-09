// @vitest-environment node
import { describe, expect, it } from "vitest";

// Exercises the REAL shiki engine with the exact options CodeBlock uses.
describe("shiki token output used by CodeBlock", () => {
  const opts = { themes: { light: "github-light", dark: "github-dark" }, defaultColor: false } as const;

  it("returns tokens with light and dark CSS variables", async () => {
    const { codeToTokens } = await import("shiki/bundle/web");
    const { tokens } = await codeToTokens("const a = 1;", { lang: "js", ...opts });
    expect(tokens[0].map((t) => t.content).join("")).toBe("const a = 1;");
    expect(tokens[0][0].htmlStyle).toHaveProperty("--shiki-light");
    expect(tokens[0][0].htmlStyle).toHaveProperty("--shiki-dark");
  }, 30_000);

  it("throws for an unknown language (CodeBlock then shows plain text)", async () => {
    const { codeToTokens } = await import("shiki/bundle/web");
    await expect(codeToTokens("x", { lang: "notalanguage" as never, ...opts })).rejects.toThrow();
  }, 30_000);
});
