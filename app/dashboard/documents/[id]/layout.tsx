import type { Metadata } from "next";
import { getDocumentMetadata } from "@/lib/metadata/dashboard";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  return getDocumentMetadata(id);
}

export default function DocumentLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
