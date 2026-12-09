
import { createAdminClient } from "@/lib/supabase/server";
import utapi from "@/lib/uploadThing";
import nodemailer from "nodemailer";

const ORPHAN_GRACE_PERIOD_MS = 24 * 60 * 60 * 1000;
const DELETE_BATCH_SIZE = 50;

const escapeHtml = (value: unknown): string =>
  String(value ?? "—")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

export type CleanupResult =
  | { ok: true; deleted: number; message: string }
  | { ok: false; error: string };

export const cleanupOrphanedImages = async (): Promise<CleanupResult> => {
  const supabase = createAdminClient();
  const cutoff = new Date(
    Date.now() - ORPHAN_GRACE_PERIOD_MS,
  ).toISOString();

  const { data: orphanedImages, error } = await supabase
    .from("images")
    .select("id, key, owner_type, nulled_at")
    .eq("type", "private")
    .is("owner_id", null)
    .not("key", "is", null)
    .lt("nulled_at", cutoff);

  if (error) {
    return { ok: false, error: "Failed to fetch orphaned images" };
  }

  if (!orphanedImages || orphanedImages.length === 0) {
    return {
      ok: true,
      deleted: 0,
      message: "No eligible orphaned images found",
    };
  }

  let deleted = 0;

  for (
    let offset = 0;
    offset < orphanedImages.length;
    offset += DELETE_BATCH_SIZE
  ) {
    const batch = orphanedImages.slice(
      offset,
      offset + DELETE_BATCH_SIZE,
    );

    const keys = batch.map((img) => img.key).filter(Boolean);

    if (keys.length === 0) continue;

    let deletionSucceeded = false;

    try {
      const { success } = await utapi.deleteFiles(keys);
      deletionSucceeded = success;
    } catch {
      return {
        ok: false,
        error: `Failed to delete orphaned image files in batch starting at ${offset}`,
      };
    }

    if (!deletionSucceeded) {
      return {
        ok: false,
        error: `UploadThing did not confirm deletion for batch starting at ${offset}`,
      };
    }

    const ids = batch.map((img) => img.id);

    const { data: removedRows, error: deleteError } = await supabase
      .from("images")
      .delete()
      .in("id", ids)
      .select("id");

    if (deleteError) {
      return {
        ok: false,
        error: "Files deleted, but failed to delete image records",
      };
    }

    deleted += removedRows?.length ?? 0;
  }

  // Best-effort notification email.
  try {
    if (
      deleted > 0 &&
      process.env.GMAIL_USER &&
      process.env.GMAIL_PASSWORD &&
      process.env.CLEANUP_NOTIFICATION_EMAIL
    ) {
      const transporter = nodemailer.createTransport({
        service: "gmail",
        auth: {
          user: process.env.GMAIL_USER,
          pass: process.env.GMAIL_PASSWORD,
        },
      });

      const info = await transporter.sendMail({
        from: `"Waraq Cleanup" <${process.env.GMAIL_USER}>`,
        to: process.env.CLEANUP_NOTIFICATION_EMAIL,
        subject: `🗑️ Cleanup Report — ${deleted} image(s) deleted`,
        html: `
          <h2>Cleanup Job Report</h2>
          <p><strong>Time:</strong> ${new Date().toUTCString()}</p>
          <p><strong>Total deleted:</strong> ${deleted}</p>
          <table border="1" cellpadding="6" cellspacing="0" style="border-collapse:collapse;width:100%">
            <thead>
              <tr>
                <th>ID</th>
                <th>Key</th>
                <th>Owner Type</th>
                <th>Nulled At</th>
              </tr>
            </thead>
            <tbody>
              ${orphanedImages
                .map(
                  (img) => `
                <tr>
                  <td>${escapeHtml(img.id)}</td>
                  <td>${escapeHtml(img.key)}</td>
                  <td>${escapeHtml(img.owner_type)}</td>
                  <td>${escapeHtml(img.nulled_at)}</td>
                </tr>
              `,
                )
                .join("")}
            </tbody>
          </table>
        `,
      });

      console.log("✅ Cleanup email sent:", info.response);
    }
  } catch (emailError) {
    console.error("❌ Cleanup email failed:", emailError);
  }

  return {
    ok: true,
    deleted,
    message: `Cleaned up ${deleted} orphaned images`,
  };
};
