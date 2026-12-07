import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import DocumentCard from "./documentCard";

const base = {
  id: "11111111-1111-4111-8111-111111111111",
  file_id: "22222222-2222-4222-8222-222222222222",
  author_id: "33333333-3333-4333-8333-333333333333",
  title: "Facing the hard problem of consciousness",
  description: "A paper about consciousness and its hard problem.",
  author_name: "David Chalmers",
  content_language: "en" as const,
  content_type: "book" as const,
  total_pages: 20,
  read_page: 0,
};

describe("DocumentCard", () => {
  it("shows the stored cover instead of a letter avatar", () => {
    render(
      <DocumentCard
        document={{ ...base, cover_url: "https://x.ufs.sh/f/cover.png" }}
      />,
    );

    expect(
      screen.getByAltText(`Cover of ${base.title}`),
    ).toBeInTheDocument();
    expect(screen.queryByText("F")).not.toBeInTheDocument();
  });

  it("shows a fallback when there is no cover", () => {
    render(<DocumentCard document={{ ...base, cover_url: null }} />);

    expect(screen.queryByAltText(`Cover of ${base.title}`)).toBeNull();
    expect(
      screen.getByRole("img", { name: `No cover for ${base.title}` }),
    ).toBeInTheDocument();
  });

  it("falls back when the cover image fails to load", () => {
    render(
      <DocumentCard
        document={{ ...base, cover_url: "https://x.ufs.sh/f/broken.png" }}
      />,
    );

    fireEvent.error(screen.getByAltText(`Cover of ${base.title}`));

    expect(
      screen.getByRole("img", { name: `No cover for ${base.title}` }),
    ).toBeInTheDocument();
  });

  it("always shows the title and author, with or without a cover", () => {
    render(
      <DocumentCard
        document={{ ...base, cover_url: "https://x.ufs.sh/f/cover.png" }}
      />,
    );

    expect(
      screen.getByRole("heading", { name: base.title }),
    ).toBeInTheDocument();
    expect(screen.getByText("David Chalmers")).toBeInTheDocument();
  });

  it("links to the document detail page", () => {
    render(<DocumentCard document={{ ...base, cover_url: null }} />);

    expect(screen.getByRole("link")).toHaveAttribute(
      "href",
      `/dashboard/documents/${base.id}`,
    );
  });
});
