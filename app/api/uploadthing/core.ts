import { createClient } from "@/lib/supabase/server";
import { createUploadthing, type FileRouter } from "uploadthing/next";
import { UploadThingError, UTFiles } from "uploadthing/server";
import { MAX_PDF_SIZE_MB } from "@/lib/constants/files";
import { buildOwnedCustomId } from "@/lib/uploadThing/ownership";

const f = createUploadthing();

const auth = async (req: Request) => {
  const supabase = await createClient();
  const authHeader = req.headers.get("authorization");
  const token = authHeader?.replace(/^Bearer\s+/i, "");

  const {
    data: { user },
    error,
  } = token
    ? await supabase.auth.getUser(token)
    : await supabase.auth.getUser();

  if (error || !user) return null;

  return { id: user.id, email: user.email, accessToken: token };
};

export const ourFileRouter = {
  imageUploader: f({
    image: {
      maxFileSize: "8MB",
      maxFileCount: 1,
    },
  })
    .middleware(async ({ req }) => {
      const user = await auth(req);

      if (!user || !user.accessToken)
        throw new UploadThingError("Unauthorized");

      return {};
    })
    .onUploadComplete(async ({ file }) => {
      return { key: file.key, ufsUrl: file.ufsUrl };
    }),
  // PDFs are uploaded straight from the browser to UploadThing, so the file
  // never passes through a Vercel Function request body (4.5 MB cap).
  //
  // This route intentionally writes nothing to Supabase: the follow-up
  // POST /api/documents/process call is the single place that registers the
  // file (and its cover), which avoids duplicate `files` rows and does not
  // depend on UploadThing's webhook reaching this deployment (it can't reach
  // a protected Preview/Staging URL). `awaitServerData: false` lets the
  // client resolve as soon as the bytes are stored instead of polling.
  documentFileUploader: f(
    {
      pdf: {
        // FileSize's *type* only autocompletes powers of two, but the SDK
        // parses any "<number><unit>" string at runtime ("50MB" = 52428800).
        maxFileSize: `${MAX_PDF_SIZE_MB}MB` as unknown as "64MB",
        maxFileCount: 1,
      },
    },
    { awaitServerData: false },
  )
    .middleware(async ({ req, files }) => {
      const user = await auth(req);

      if (!user || !user.accessToken)
        throw new UploadThingError("Unauthorized");

      // Ownership proof. The customId is assigned HERE, on the server, from
      // the authenticated user's id, and a client cannot set or change it.
      // /api/documents/process later accepts a file only if its customId
      // starts with the caller's own user id, so a key/URL alone never
      // proves ownership.
      return {
        userId: user.id,
        [UTFiles]: files.map((file) => ({
          ...file,
          customId: buildOwnedCustomId(user.id),
        })),
      };
    })
    .onUploadComplete(async () => {}),
} satisfies FileRouter;

export type ourFileRouter = typeof ourFileRouter;
