import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { formatPageMetadataTitle } from "@/lib/constants/titles";

export async function getAuthorMetadata(id: string): Promise<Metadata> {
  let title = "Author Details";

  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("authors_view")
      .select("full_name")
      .eq("id", id)
      .maybeSingle();

    if (!error && data?.full_name) {
      title = data.full_name;
    }
  } catch {
    // Keep a useful fallback title if metadata lookup is unavailable.
  }

  return { title: formatPageMetadataTitle(title) };
}

export async function getDocumentMetadata(
  id: string,
  prefix?: string,
): Promise<Metadata> {
  let title = "Document Details";

  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("documents_view")
      .select("title")
      .eq("id", id)
      .maybeSingle();

    if (!error && data?.title) {
      title = data.title;
    }
  } catch {
    // Keep a useful fallback title if metadata lookup is unavailable.
  }

  return {
    title: formatPageMetadataTitle(prefix ? `${prefix}: ${title}` : title),
  };
}

export async function getNoteMetadata(id: string): Promise<Metadata> {
  let title = "Note Details";

  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("notes")
      .select("title")
      .eq("id", id)
      .maybeSingle();

    if (!error && data?.title) {
      title = data.title || "Untitled note";
    } else if (!error && data) {
      title = "Untitled note";
    }
  } catch {
    // Keep a useful fallback title if metadata lookup is unavailable.
  }

  return { title: formatPageMetadataTitle(title) };
}
