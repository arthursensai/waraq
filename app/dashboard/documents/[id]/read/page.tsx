"use client";

import { Suspense } from "react";
import dynamic from "next/dynamic";
import { Loader } from "@/components/ui/loader";

const DocumentReader = dynamic(
  () => import("@/src/features/reader/components/documentReader"),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full items-center justify-center">
        <Loader text="Preparing PDF reader…" size="lg" />
      </div>
    ),
  },
);

const Page = ({ params }: { params: Promise<{ id: string }> }) => {
  return (
    <div className="h-full min-h-0 w-full overflow-hidden">
      <Suspense
        fallback={
          <div className="flex h-full items-center justify-center">
            <Loader text="Loading reader…" size="lg" />
          </div>
        }
      >
        <DocumentReader params={params} />
      </Suspense>
    </div>
  );
};

export default Page;
