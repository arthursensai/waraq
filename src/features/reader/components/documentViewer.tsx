"use client";

import { useZoom } from "@embedpdf/plugin-zoom/react";
import { useSaveCurrentPage, useScrollToPageOnLoad } from "../readerHooks";
import { DocumentContent } from "@embedpdf/plugin-document-manager/react";
import { FullscreenProvider } from "@embedpdf/plugin-fullscreen/react";
import { Viewport } from "@embedpdf/plugin-viewport/react";
import { Scroller } from "@embedpdf/plugin-scroll/react";
import { RenderLayer } from "@embedpdf/plugin-render/react";

const DocumentViewer = ({
  activeDocumentId,
  initialPage = 1,
  onSavePage,
}: {
  activeDocumentId: string;
  initialPage?: number;
  onSavePage: (page: number) => void;
}) => {
  const { state: zoomState } = useZoom(activeDocumentId);

  useScrollToPageOnLoad(activeDocumentId, initialPage);
  useSaveCurrentPage({ documentId: activeDocumentId, onSavePage });

  const currentScale = zoomState?.currentZoomLevel ?? 1;
  const renderScale =
    currentScale *
    (typeof window !== "undefined" ? Math.min(window.devicePixelRatio, 2) : 1);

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

        return (
          <div className="relative h-full min-h-0 w-full">
            <FullscreenProvider>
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
                        backgroundColor: "white",
                      }}
                    >
                      <RenderLayer
                        documentId={activeDocumentId}
                        pageIndex={pageIndex}
                        scale={renderScale}
                      />
                    </div>
                  )}
                />
              </Viewport>
            </FullscreenProvider>
          </div>
        );
      }}
    </DocumentContent>
  );
};

export default DocumentViewer;
