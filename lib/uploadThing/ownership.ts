/**
 * Proof of ownership for PDFs uploaded straight to UploadThing.
 *
 * `documentFileUploader`'s middleware stamps every file with a customId that
 * starts with the authenticated user's id. UploadThing only lets the server
 * (that middleware) set it, so later on `/api/documents/process` can check
 * `customId.startsWith(`${user.id}_`)` against the user it authenticated
 * itself, never against anything the client claims.
 */
export const ownerPrefix = (userId: string) => `${userId}_`;

export const buildOwnedCustomId = (userId: string) =>
  `${ownerPrefix(userId)}${crypto.randomUUID()}`;

export const isOwnedCustomId = (customId: unknown, userId: string) =>
  typeof customId === "string" &&
  customId.length <= 128 &&
  customId.length > ownerPrefix(userId).length &&
  customId.startsWith(ownerPrefix(userId));
