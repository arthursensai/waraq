import { describe, expect, it } from "vitest";
import { MAX_PDF_SIZE_BYTES, MAX_PDF_SIZE_MB } from "@/lib/constants/files";
import { toUploadErrorMessage, validatePdfFile } from "./uploadErrors";

const makeFile = (name: string, type: string, size: number) => {
  const file = new File(["x"], name, { type });
  Object.defineProperty(file, "size", { value: size });
  return file;
};

describe("validatePdfFile", () => {
  it("accepts a PDF below the old 5MB ceiling", () => {
    expect(
      validatePdfFile(makeFile("a.pdf", "application/pdf", 3 * 1024 * 1024)),
    ).toBeNull();
  });

  it("accepts a PDF above 5MB (the case that used to fail)", () => {
    expect(
      validatePdfFile(makeFile("a.pdf", "application/pdf", 6 * 1024 * 1024)),
    ).toBeNull();
  });

  it("accepts a PDF exactly at the maximum", () => {
    expect(
      validatePdfFile(
        makeFile("a.pdf", "application/pdf", MAX_PDF_SIZE_BYTES),
      ),
    ).toBeNull();
  });

  it("rejects a PDF over the maximum with a clear message", () => {
    const message = validatePdfFile(
      makeFile("a.pdf", "application/pdf", MAX_PDF_SIZE_BYTES + 1),
    );
    expect(message).toContain(`${MAX_PDF_SIZE_MB}MB`);
  });

  it("rejects non-PDF files", () => {
    expect(validatePdfFile(makeFile("a.png", "image/png", 1000))).toBe(
      "Only PDF files are allowed.",
    );
  });

  it("rejects empty files", () => {
    expect(validatePdfFile(makeFile("a.pdf", "application/pdf", 0))).toBe(
      "This file is empty.",
    );
  });

  it("accepts a .pdf whose browser-reported type is empty", () => {
    expect(validatePdfFile(makeFile("book.PDF", "", 1000))).toBeNull();
  });
});

describe("toUploadErrorMessage", () => {
  it("explains an expired session", () => {
    expect(toUploadErrorMessage(new Error("Unauthorized"))).toContain(
      "sign in",
    );
  });

  it("explains oversize rejections from the SDK", () => {
    expect(
      toUploadErrorMessage(new Error("File size exceeds the max size")),
    ).toContain(`${MAX_PDF_SIZE_MB}MB`);
  });

  it("explains network failures", () => {
    expect(toUploadErrorMessage(new TypeError("Failed to fetch"))).toContain(
      "Network",
    );
  });

  it("passes through server messages that are already readable", () => {
    expect(
      toUploadErrorMessage(new Error("The uploaded file is not a valid PDF.")),
    ).toBe("The uploaded file is not a valid PDF.");
  });

  it("has a generic fallback for non-Error values", () => {
    expect(toUploadErrorMessage("boom")).toContain("try again");
  });
});
