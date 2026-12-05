import type { Metadata } from "next";
import AuthorPreview from "@/src/features/author/components/authorPreview";
import { getAuthorMetadata } from "@/lib/metadata/dashboard";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  return getAuthorMetadata(id);
}

const Page = async ({ params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;

  return (
    <section className="w-full min-h-svh flex flex-col items-center justify-center">
      <AuthorPreview id={id} />
    </section>
  );
};

export default Page;
