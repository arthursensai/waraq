import DocumentPreview from "@/src/features/document/components/documentPreview";

const Page = async ({ params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;

  return (
    <section className="flex w-full flex-1 flex-col items-center">
      <DocumentPreview id={id} />
    </section>
  );
};

export default Page;
