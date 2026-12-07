import type { Metadata } from "next";
import NotePreview from "@/src/features/note/components/notePreview";
import { getNoteMetadata } from "@/lib/metadata/dashboard";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  return getNoteMetadata(id);
}

const Page = async ({ params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;

  return (
    <section className="flex w-full flex-1 flex-col items-center">
      <NotePreview id={id} />
    </section>
  );
};

export default Page;
