import { NextResponse } from "next/server";
import { checkAuth } from "@/handlers/checkAuth";
import utapi from "@/lib/uploadThing";
import { saveFile } from "@/src/features/files/filesApi";
import {
  ProcessError,
  processUploadedDocument,
} from "@/src/features/document/processUpload";

// mupdf (WASM) needs the Node.js runtime.
export const runtime = "nodejs";
export const maxDuration = 60;

export const POST = checkAuth(async ({ req, supabase, user }) => {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  // The client only names the file (customId). Key and URL come from
  // UploadThing; anything else in the body is ignored.
  const { customId } = (body ?? {}) as { customId?: unknown };

  try {
    const result = await processUploadedDocument(
      { customId },
      {
        supabase,
        userId: user.id,
        storage: {
          resolveByCustomId: async (id) => {
            const { data } = await utapi.getFileUrls(id, {
              keyType: "customId",
            });
            return data[0] ?? null;
          },
          saveCover: (file, name) => saveFile(file, name),
          deleteKeys: async (keys) => {
            const { success } = await utapi.deleteFiles(keys);
            if (!success) throw new Error("deleteFiles reported failure");
          },
        },
      },
    );

    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    if (err instanceof ProcessError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("process route error:", err);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
});
