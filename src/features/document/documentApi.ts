import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { uploadFiles } from "@/lib/uploadThing/image-router";
import { DocumentSchemaType, DocumentUpdateSchemaType } from "./documentSchema";
import { validatePdfFile, toUploadErrorMessage } from "./uploadErrors";

type CoverRow = { owner_id: string; url: string };

/**
 * Covers live in `images` (owner_type = "document", owner_id = document id),
 * written when a document is created. Looked up through the user's own
 * client, so RLS still decides what is visible. A failure here must never
 * break the library: documents simply fall back to the placeholder cover.
 */
const COVER_QUERY_CHUNK = 50;

const fetchCoverRows = async (
  supabase: SupabaseClient,
  documentIds: string[],
): Promise<CoverRow[]> => {
  if (documentIds.length === 0) return [];

  const rows: CoverRow[] = [];
  // Only covers of documents the caller can already see (ids come from
  // documents_view), in chunks to keep the request URL short.
  for (let i = 0; i < documentIds.length; i += COVER_QUERY_CHUNK) {
    const { data, error } = await supabase
      .from("images")
      .select("owner_id, url")
      .eq("owner_type", "document")
      .is("nulled_at", null)
      .in("owner_id", documentIds.slice(i, i + COVER_QUERY_CHUNK));

    if (error || !data) continue;
    rows.push(...(data as CoverRow[]));
  }
  return rows;
};

export const attachCovers = <T extends { id: string }>(
  documents: T[],
  covers: CoverRow[],
): (T & { cover_url: string | null })[] => {
  const byDocument = new Map<string, string>();
  for (const cover of covers) {
    if (cover.owner_id && cover.url && !byDocument.has(cover.owner_id)) {
      byDocument.set(cover.owner_id, cover.url);
    }
  }

  return documents.map((document) => {
    // Prefer a cover URL the view already exposes, if any.
    const fromView = (document as { cover_url?: string | null }).cover_url;
    return {
      ...document,
      cover_url: fromView || byDocument.get(document.id) || null,
    };
  });
};

export const fetchDocuments = async () => {
  const supabase = createClient();
  const { data, error } = await supabase.from("documents_view").select("*");

  if (error) throw new Error("Error fetching documents");

  const covers = await fetchCoverRows(
    supabase,
    (data ?? []).map((d: { id: string }) => d.id),
  );

  return attachCovers(data ?? [], covers);
};

export const fetchDocument = async (id: string) => {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("documents_view")
    .select("*")
    .eq("id", id)
    .single();

  if (error) throw new Error("Error fetching documents");

  const covers = await fetchCoverRows(supabase, [id]);

  return attachCovers([data], covers)[0];
};

export type UploadStage = "uploading" | "processing";

export const uploadFile = async (
  documentFile: File,
  {
    onProgress,
    onStage,
  }: {
    onProgress?: (percent: number) => void;
    onStage?: (stage: UploadStage) => void;
  } = {},
) => {
  const validationError = validatePdfFile(documentFile);
  if (validationError) throw new Error(validationError);

  const supabase = createClient();

  try {
    const {
      data: { session },
      error: sessionError,
    } = await supabase.auth.getSession();

    if (sessionError || !session?.access_token) {
      throw new Error("Your session expired. Please sign in again.");
    }

    const token = session.access_token;

    // 1) Browser -> UploadThing directly. The PDF never goes through a
    //    Vercel Function body, so Vercel's ~4.5 MB limit does not apply.
    onStage?.("uploading");
    const uploaded = await uploadFiles("documentFileUploader", {
      files: [documentFile],
      headers: { Authorization: `Bearer ${token}` },
      onUploadProgress: ({ progress }) => onProgress?.(Math.round(progress)),
    });

    const result = uploaded[0];
    if (!result?.customId) throw new Error("Upload failed");
    onProgress?.(100);

    // 2) Tiny JSON call: the server reads the stored file from UploadThing,
    //    counts pages, renders the first-page cover and registers both.
    onStage?.("processing");
    const res = await fetch("/api/documents/process", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ customId: result.customId }),
    });

    const data = await res.json().catch(() => null);

    if (!res.ok) {
      throw new Error(data?.error || "Upload failed");
    }

    return data as {
      fileId: string;
      totalPages: number;
      coverId: string;
      coverUrl: string;
    };
  } catch (err: unknown) {
    console.error("Upload API error:", err);
    throw new Error(toUploadErrorMessage(err));
  }
};

export const createDocument = async ({
  document,
  imageId,
}: {
  document: DocumentSchemaType;
  imageId: string;
}) => {
  const supabase = createClient();

  try {
    // id is generated by the database and tags aren't a column on
    // "documents" — both are intentionally excluded from the insert.
    const { id, tags, ...documentPayload } = document;
    void id;
    void tags;
    const { data: documentData, error: insertError } = await supabase
      .from("documents")
      .insert(documentPayload)
      .select()
      .single();

    if (insertError || !documentData) {
      throw new Error("Error creating your document");
    }

    const { error: updateError } = await supabase
      .from("files")
      .update({ status: "completed" })
      .eq("id", document.file_id);

    const { error: updateCoverError } = await supabase
      .from("images")
      .update({ owner_id: documentData.id, owner_type: "document" })
      .eq("id", imageId);

    if (updateError) {
      console.warn(
        `Document created but failed to update file status for file_id=${document.file_id}`,
      );
    }

    if (updateCoverError) {
      console.warn(
        `Document created but failed to update cover status for image_id=${imageId}`,
      );
    }

    return documentData;
  } catch (err: unknown) {
    console.error("createDocument error:", err);
    const message = err instanceof Error ? err.message : undefined;
    throw new Error(message || "Error creating document");
  }
};

export const updateDocument = async (
  updatedDocument: DocumentUpdateSchemaType,
) => {
  const { id, title, description, content_type, content_language } =
    updatedDocument;

  if (!id) throw new Error("Document id is required to update a document");

  const supabase = createClient();

  const { data, error } = await supabase
    .from("documents")
    .update({ title, description, content_type, content_language })
    .eq("id", id)
    .select()
    .single();

  if (error) throw new Error("Error updating your document");

  return data;
};
