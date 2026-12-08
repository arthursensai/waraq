import { NextResponse } from "next/server";
import { checkAuth } from "@/handlers/checkAuth";
import { generateAiResponse } from "@/lib/ai";
import {
  currentEmbeddingVersion,
  getEmbeddingProvider,
  toVectorLiteral,
} from "@/lib/ai/embeddings";
import { retrieveContext, type RetrievalOutcome } from "@/lib/rag/retrieval";

const MAX_QUESTION_LENGTH = 1000;

export const POST = checkAuth(async ({ req, supabase, user }) => {
  const body = await req.json().catch(() => null);
  const documentId = body?.documentId as string | undefined;
  const question = (body?.question as string | undefined)?.trim();

  if (!documentId || !question) {
    return NextResponse.json(
      { error: "documentId and question are required" },
      { status: 400 },
    );
  }

  if (question.length > MAX_QUESTION_LENGTH) {
    return NextResponse.json(
      { error: `Question must be at most ${MAX_QUESTION_LENGTH} characters.` },
      { status: 400 },
    );
  }

  // Going through the user's own Supabase client (not a service-role
  // client) means RLS still applies here — a user can only ask about
  // documents they're actually allowed to read.
  const { data: document, error } = await supabase
    .from("documents_view")
    .select("title, description, author_name, content_type, content_language")
    .eq("id", documentId)
    .single();

  if (error || !document) {
    return NextResponse.json({ error: "Document not found" }, { status: 404 });
  }

  // Retrieval only ever uses chunks embedded by the CURRENT provider/model
  // (the version string is part of the RPC filter), and the question is
  // embedded by that same provider. Failures are surfaced, not hidden: the
  // model is told why it has no excerpts and the response reports it.
  const retrieval: RetrievalOutcome = await retrieveContext({
    supabase,
    documentId,
    question,
    getProvider: getEmbeddingProvider,
    versionOf: currentEmbeddingVersion,
    toVectorLiteral,
  });
  const contextBlock = retrieval.contextBlock;

  const prompt = `You are a helpful reading assistant inside "Waraq", a document/book library app.
A user is currently reading the following document:

Title: ${document.title}
Author: ${document.author_name}
Description: ${document.description}
Type: ${document.content_type}
Language: ${document.content_language}

${
  contextBlock
    ? `Here are the most relevant excerpts from the document's actual content, each labelled with its page number(s):\n\n${contextBlock}\n\nAnswer the user's question using these excerpts whenever they're relevant. Cite the page number(s) your answer comes from, like (p. 12). Only cite pages shown in the excerpts.`
    : `${retrieval.promptNote} Answer using only the metadata above, say clearly that you could not consult the book's text, and do not invent page numbers.`
}
Keep the answer concise and relevant to the document. If the question can't be answered from the information you have, say so honestly instead of making something up.

User's question: ${question}`;

  try {
    const answer = await generateAiResponse(prompt);

    // Persist the exchange so it survives navigation/reloads. This runs
    // through the user's own client, so RLS still requires user_id to
    // match auth.uid(). A history-save failure shouldn't fail the request
    // the user is waiting on, so we only log it.
    const { error: historyError } = await supabase
      .from("ai_chat_messages")
      .insert([
        { user_id: user.id, document_id: documentId, role: "user", content: question },
        { user_id: user.id, document_id: documentId, role: "ai", content: answer },
      ]);

    if (historyError) {
      console.error("Failed to save AI chat history:", historyError);
    }

    return NextResponse.json(
      { answer, retrieval: retrieval.status },
      { status: 200 },
    );
  } catch (err) {
    console.error("AI request failed:", err);
    return NextResponse.json({ error: "AI request failed" }, { status: 500 });
  }
});
