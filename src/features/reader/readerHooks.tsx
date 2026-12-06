"use client";

import { useDocumentManagerCapability } from "@embedpdf/plugin-document-manager/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useCapability } from "@embedpdf/core/react";
import type { ScrollPlugin } from "@embedpdf/plugin-scroll";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { fetchFile } from "./readerApi";

export const useFetchFile = (id: string) => {
  return useQuery({
    queryKey: ["reader", "documents", id],
    queryFn: async () => fetchFile(id),
    enabled: Boolean(id),
    // The reader uses a separate key from the full document-details query.
    // Do not retain this partial reader payload after leaving the reader.
    gcTime: 0,
  });
};

export const DocumentRunTime = ({ url }: { url: string }) => {
  const { provides: docManager } = useDocumentManagerCapability();

  useEffect(() => {
    if (docManager && url) {
      docManager.openDocumentUrl({ url });
    }
  }, [docManager, url]);

  return null;
};

interface SmartSaverOptions {
  documentId: string;
  onSavePage: (page: number) => Promise<void> | void;
}

export const useSaveCurrentPage = ({
  documentId,
  onSavePage,
}: SmartSaverOptions) => {
  const { provides: scroll } = useCapability<ScrollPlugin>("scroll");
  const queryClient = useQueryClient();
  const [currentPage, setCurrentPage] = useState<number>(1);
  const onSavePageRef = useRef(onSavePage);
  const pendingPageRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const consecutiveFailuresRef = useRef(0);

  // Keep the latest callback without recreating the page-change subscription.
  onSavePageRef.current = onSavePage;

  const flushPendingSave = useCallback(async () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    const page = pendingPageRef.current;
    if (page === null) return;

    pendingPageRef.current = null;

    try {
      await onSavePageRef.current(page);
      consecutiveFailuresRef.current = 0;

      // Keep both the reader payload and the full document-details payload
      // consistent with the value that was successfully persisted.
      const updateReadPage = (current: unknown) =>
        current && typeof current === "object"
          ? { ...current, read_page: page }
          : current;

      queryClient.setQueryData(
        ["reader", "documents", documentId],
        updateReadPage,
      );
      queryClient.setQueryData(["documents", documentId], updateReadPage);
    } catch {
      consecutiveFailuresRef.current += 1;

      // Avoid noisy toasts for transient failures; report only repeated ones.
      if (consecutiveFailuresRef.current === 3) {
        toast.error("Reading progress could not be saved. Check your connection.");
      }
    }
  }, [documentId, queryClient]);

  useEffect(() => {
    if (!scroll || !documentId) return;

    const unsubscribe = scroll.onPageChange((event) => {
      if (event.documentId !== documentId) return;

      setCurrentPage(event.pageNumber);
      pendingPageRef.current = event.pageNumber;

      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        void flushPendingSave();
      }, 500);
    });

    const handlePageHide = () => {
      void flushPendingSave();
    };

    window.addEventListener("pagehide", handlePageHide);

    return () => {
      unsubscribe();
      window.removeEventListener("pagehide", handlePageHide);
      // Flush the latest page when leaving the reader instead of discarding
      // the trailing 500 ms debounce.
      void flushPendingSave();
    };
  }, [scroll, documentId, flushPendingSave]);

  return currentPage;
};

export const useScrollToPageOnLoad = (
  documentId: string,
  initialPage: number,
) => {
  const { provides: scrollCapability } = useCapability<ScrollPlugin>("scroll");

  useEffect(() => {
    if (!scrollCapability || !documentId) return;

    const unsubscribe = scrollCapability.onLayoutReady((event) => {
      if (event.documentId === documentId && event.isInitial) {
        scrollCapability.forDocument(documentId).scrollToPage({
          pageNumber: Math.max(1, initialPage || 1),
          behavior: "instant",
        });
      }
    });

    return unsubscribe;
  }, [scrollCapability, documentId, initialPage]);
};
