import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Add an Author | Waraq",
};

export default function NewAuthorLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
