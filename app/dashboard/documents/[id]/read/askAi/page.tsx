import type { Metadata, Viewport } from "next";
import AiChat from "@/src/features/ai/components/aiChat";
import { getDocumentMetadata } from "@/lib/metadata/dashboard";

export const viewport: Viewport = {
  interactiveWidget: "resizes-content",
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  return getDocumentMetadata(id, "Ask AI");
}

const Page = async ({ params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;

  return (
    <section className="h-full w-full">
      <AiChat documentId={id} />
    </section>
  );
};

export default Page;
