"use client";

import { useSaveCurrentPage, useScrollToPageOnLoad } from "../readerHooks";
import { DocumentContent } from "@embedpdf/plugin-document-manager/react";
import { Viewport } from "@embedpdf/plugin-viewport/react";
import { Scroller } from "@embedpdf/plugin-scroll/react";
import { RenderLayer } from "@embedpdf/plugin-render/react";

// <RenderLayer> already renders at (document zoom × dpr), where dpr defaults to
// window.devicePixelRatio. Passing our own `scale` that also included the DPR
// applied it twice (up to 6× on a 3× phone). We only cap the DPR at 2 so page
// bitmaps stay small on high-density phones.
const getRenderDpr = () =>
  typeof window === "undefined" ? 1 : Math.min(window.devicePixelRatio || 1, 2);

const DocumentViewer = ({
  activeDocumentId,
  initialPage = 1,
  onSavePage,
}: {
  activeDocumentId: string;
  initialPage?: number;
  onSavePage: (page: number) => void;
}) => {
  useScrollToPageOnLoad(activeDocumentId, initialPage);
  useSaveCurrentPage({ documentId: activeDocumentId, onSavePage });

  const renderDpr = getRenderDpr();

  return (
    <DocumentContent documentId={activeDocumentId}>
      {({ isLoaded, isLoading, isError }) => {
        if (isLoading) {
          return (
            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
              Loading PDF pages…
            </div>
          );
        }

        if (isError) {
          return (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
              <p className="font-medium">This PDF could not be opened.</p>
              <p className="max-w-md text-sm text-muted-foreground">
                The file may be unavailable or the PDF may be damaged. Check your
                connection and try loading it again.
              </p>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
              >
                Retry
              </button>
            </div>
          );
        }

        if (!isLoaded) return null;

        // The Viewport is the scroll container, so it needs a bounded height.
        // `absolute inset-0` pins it to the reader's `relative` slot instead of
        // relying on a chain of percentage heights.
        return (
          <div className="absolute inset-0">
            <Viewport
              documentId={activeDocumentId}
              style={{
                height: "100%",
                width: "100%",
                backgroundColor: "var(--muted)",
                overflow: "auto",
              }}
            >
              <Scroller
                documentId={activeDocumentId}
                renderPage={({ width, height, pageIndex }) => (
                  <div
                    style={{
                      width,
                      height,
                      margin: "0 auto",
                      position: "relative",
                      backgroundColor: "white",
                    }}
                  >
                    <RenderLayer
                      documentId={activeDocumentId}
                      pageIndex={pageIndex}
                      dpr={renderDpr}
                    />
                  </div>
                )}
              />
            </Viewport>
          </div>
        );
      }}
    </DocumentContent>
  );
};

export default DocumentViewer;
