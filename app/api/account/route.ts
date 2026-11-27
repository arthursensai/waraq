import { NextResponse } from "next/server";
import { checkAuth } from "@/handlers/checkAuth";
import { createAdminClient } from "@/lib/supabase/server";
import utapi from "@/lib/uploadThing";

// DELETE /api/account — permanently deletes the signed-in user's account.
// Server-only: deleting an auth user needs the service-role key, which must
// never reach the browser.
export const DELETE = checkAuth(async ({ supabase, user }) => {
  // 1. Collect the user's UploadThing keys *before* anything is deleted.
  //    `supabase` here is the user's own client, so RLS already limits these
  //    queries to rows the user owns.
  const [{ data: files }, { data: images }] = await Promise.all([
    supabase.from("files").select("key"),
    supabase.from("images").select("key"),
  ]);

  const keys = [...(files ?? []), ...(images ?? [])]
    .map((row) => row.key as string | null)
    .filter((key): key is string => !!key);

  // 2. Delete the auth user. Profile, documents, notes, chat history, etc.
  //    must be removed through ON DELETE CASCADE foreign keys. If one isn't,
  //    this fails and nothing has been lost yet.
  const admin = createAdminClient();
  const { error } = await admin.auth.admin.deleteUser(user.id);

  if (error) {
    console.error("deleteAccount failed:", error);
    return NextResponse.json(
      { error: "Could not delete your account. Please contact support." },
      { status: 500 },
    );
  }

  // 3. Best-effort: remove the stored files. The account is already gone, so
  //    a failure here must not turn into an error for the user.
  if (keys.length > 0) {
    try {
      await utapi.deleteFiles(keys);
    } catch (err) {
      console.error("deleteAccount: UploadThing cleanup failed:", err);
    }
  }

  return NextResponse.json({ ok: true });
});
