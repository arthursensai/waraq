import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Create a Document | Waraq",
};

export default function NewDocumentLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
