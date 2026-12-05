"use client";

import { createPluginRegistration } from "@embedpdf/core";
import { EmbedPDF } from "@embedpdf/core/react";
import { DocumentManagerPluginPackage } from "@embedpdf/plugin-document-manager/react";
import { ViewportPluginPackage } from "@embedpdf/plugin-viewport/react";
import {
  ScrollPluginPackage,
  ScrollStrategy,
  useScroll,
} from "@embedpdf/plugin-scroll/react";
import { RenderPluginPackage } from "@embedpdf/plugin-render/react";
import { ZoomPluginPackage, ZoomMode, useZoom } from "@embedpdf/plugin-zoom/react";
import { FullscreenPluginPackage } from "@embedpdf/plugin-fullscreen/react";
import DocumentViewer from "./documentViewer";
import { DocumentRunTime, useFetchFile } from "../readerHooks";
import { usePdfEngine } from "../pdfEngineProvider";
import { use, useEffect, useRef, useState, type FormEvent } from "react";
import { Loader } from "@/components/ui/loader";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import {
  ArrowLeft,
  Bot,
  Maximize,
  Minimize,
  Minus,
  Plus,
  StickyNote,
} from "lucide-react";
import { updateCurrentPage } from "../readerApi";

const plugins = [
  createPluginRegistration(DocumentManagerPluginPackage, { maxDocuments: 1 }),
  createPluginRegistration(ViewportPluginPackage),
  createPluginRegistration(ScrollPluginPackage, {
    defaultStrategy: ScrollStrategy.Vertical,
  }),
  createPluginRegistration(RenderPluginPackage),
  createPluginRegistration(ZoomPluginPackage, {
    defaultZoomLevel: ZoomMode.FitWidth,
  }),
  createPluginRegistration(FullscreenPluginPackage),
];

function ReaderToolbar({
  documentId,
  title,
  onToggleFullscreen,
  isFullscreen,
}: {
  documentId: string;
  title: string;
  onToggleFullscreen: () => void;
  isFullscreen: boolean;
}) {
  const { provides: scroll, state: scrollState } = useScroll(documentId);
  const { provides: zoom, state: zoomState } = useZoom(documentId);
  const [pageInput, setPageInput] = useState(String(scrollState.currentPage || 1));

  useEffect(() => {
    setPageInput(String(scrollState.currentPage || 1));
  }, [scrollState.currentPage]);

  const goToPage = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const requestedPage = Number(pageInput);
    if (
      !Number.isInteger(requestedPage) ||
      requestedPage < 1 ||
      requestedPage > scrollState.totalPages
    ) {
      setPageInput(String(scrollState.currentPage || 1));
      return;
    }
    scroll?.scrollToPage({ pageNumber: requestedPage, behavior: "smooth" });
  };

  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-background px-3 py-2">
      <div className="flex min-w-0 items-center gap-2">
        <Button asChild size="icon" variant="ghost" aria-label="Back to document details">
          <Link href={`/dashboard/documents/${documentId}`}>
            <ArrowLeft className="size-4" />
          </Link>
        </Button>
        <span className="max-w-[min(38vw,28rem)] truncate text-sm font-medium" title={title}>
          {title}
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-1">
        <form onSubmit={goToPage} className="flex items-center gap-1">
          <label htmlFor="reader-page-number" className="sr-only">Go to page</label>
          <input
            id="reader-page-number"
            type="number"
            min={1}
            max={Math.max(1, scrollState.totalPages)}
            value={pageInput}
            onChange={(event) => setPageInput(event.target.value)}
            className="h-8 w-14 rounded-md border border-input bg-background px-2 text-center text-sm"
            aria-label="Current page number"
          />
          <span className="mr-1 text-xs text-muted-foreground">
            of {scrollState.totalPages || "—"}
          </span>
        </form>

        <Button
          size="icon"
          variant="ghost"
          aria-label="Zoom out"
          disabled={!zoom}
          onClick={() => zoom?.zoomOut()}
        >
          <Minus className="size-4" />
        </Button>
        <span className="min-w-12 text-center text-xs tabular-nums text-muted-foreground">
          {Math.round((zoomState?.currentZoomLevel ?? 1) * 100)}%
        </span>
        <Button
          size="icon"
          variant="ghost"
          aria-label="Zoom in"
          disabled={!zoom}
          onClick={() => zoom?.zoomIn()}
        >
          <Plus className="size-4" />
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => zoom?.requestZoom(ZoomMode.FitWidth)}
          disabled={!zoom}
        >
          Fit
        </Button>
        <Button
          size="icon"
          variant="ghost"
          aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
          onClick={onToggleFullscreen}
        >
          {isFullscreen ? <Minimize className="size-4" /> : <Maximize className="size-4" />}
        </Button>
        <Button asChild size="sm" variant="outline">
          <Link href={`/dashboard/documents/${documentId}/read/askAi`}>
            <Bot className="mr-1 size-4" />
            Ask AI
          </Link>
        </Button>
        <Button asChild size="sm" variant="outline">
          <Link href="/dashboard/notes">
            <StickyNote className="mr-1 size-4" />
            Notes
          </Link>
        </Button>
      </div>
    </div>
  );
}

const DocumentReader = ({ params }: { params: Promise<{ id: string }> }) => {
  const { id } = use(params);
  const {
    data: readerDocument,
    isLoading,
    isError,
    refetch,
  } = useFetchFile(id);
  const { engine, isLoading: engineLoading, error: engineError, requestEngine } = usePdfEngine();
  const readerRef = useRef<HTMLDivElement>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    requestEngine();
  }, [requestEngine]);

  useEffect(() => {
    const updateFullscreenState = () => {
      setIsFullscreen(window.document.fullscreenElement === readerRef.current);
    };
    window.document.addEventListener("fullscreenchange", updateFullscreenState);
    return () =>
      window.document.removeEventListener("fullscreenchange", updateFullscreenState);
  }, []);

  const toggleFullscreen = async () => {
    const element = readerRef.current;
    if (!element) return;
    try {
      if (window.document.fullscreenElement === element) {
        await window.document.exitFullscreen();
      } else {
        await element.requestFullscreen();
      }
    } catch {
      // Fullscreen can be unavailable in embedded or restricted browsers.
    }
  };

  if (engineError) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <h1 className="text-lg font-semibold">The PDF reader could not start</h1>
        <p className="max-w-md text-sm text-muted-foreground">Please reload the page and try again. If the problem continues, try another browser or device.</p>
        <Button onClick={() => window.location.reload()}>Reload reader</Button>
      </div>
    );
  }

  if (engineLoading || !engine) {
    return <div className="flex h-full items-center justify-center"><Loader text="Preparing PDF reader…" size="lg" /></div>;
  }

  if (isLoading) {
    return <div className="flex h-full items-center justify-center"><Loader text="Loading document…" size="lg" /></div>;
  }

  if (isError || !readerDocument?.file_url) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <h1 className="text-lg font-semibold">Unable to load this document</h1>
        <p className="max-w-md text-sm text-muted-foreground">
          Check your connection or try again. If the problem continues, the document may no longer be available.
        </p>
        <Button onClick={() => void refetch()}>Retry</Button>
        <Button asChild variant="outline">
          <Link href={`/dashboard/documents/${id}`}>Back to document details</Link>
        </Button>
      </div>
    );
  }

  return (
    <div ref={readerRef} className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-background">
      <EmbedPDF engine={engine} plugins={plugins}>
        {({ activeDocumentId }) =>
          activeDocumentId ? (
            <>
              <DocumentRunTime url={readerDocument.file_url} />
              <ReaderToolbar
                documentId={activeDocumentId}
                title={readerDocument.title || "Untitled document"}
                onToggleFullscreen={toggleFullscreen}
                isFullscreen={isFullscreen}
              />
              <div className="min-h-0 flex-1 overflow-hidden">
                <DocumentViewer
                  activeDocumentId={activeDocumentId}
                  initialPage={readerDocument.read_page || 1}
                  onSavePage={async (page) => {
                    await updateCurrentPage({ id, newPage: page });
                  }}
                />
              </div>
            </>
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
              Preparing your document…
            </div>
          )
        }
      </EmbedPDF>
    </div>
  );
};

export default DocumentReader;
