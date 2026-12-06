import { describe, expect, it } from "vitest";
import {
  formatPageMetadataTitle,
  resolvePageTitle,
} from "./titles";

describe("resolvePageTitle", () => {
  it.each([
    ["/dashboard", "Your Dashboard"],
    ["/dashboard/profile", "Your Profile"],
    ["/dashboard/documents", "Documents"],
    ["/dashboard/documents/new", "Create a Document"],
    ["/dashboard/documents/doc-123", "Document Details"],
    ["/dashboard/documents/doc-123/read", "Read Document"],
    ["/dashboard/documents/doc-123/read/askAi", "Ask AI"],
    ["/dashboard/authors", "Authors"],
    ["/dashboard/authors/author-123", "Author Details"],
    ["/dashboard/notes", "Notes"],
    ["/dashboard/notes/new", "Write a Note"],
    ["/dashboard/notes/note-123", "Note Details"],
    ["/dashboard/notes/note-123/", "Note Details"],
  ])("resolves %s to %s", (pathname, expected) => {
    expect(resolvePageTitle(pathname)).toBe(expected);
  });

  it("does not expose unknown route segments or identifiers", () => {
    expect(resolvePageTitle("/dashboard/unknown/private-id")).toBe("Dashboard");
  });
});

describe("formatPageMetadataTitle", () => {
  it("adds the Waraq brand to page titles", () => {
    expect(formatPageMetadataTitle("A Book")).toBe("A Book | Waraq");
  });
});
