/**
 * Conservative UploadThing deletion planner for Waraq account deletion.
 *
 * All ownership/reference reads MUST use the service-role client. A session-scoped
 * client cannot see other users' rows and therefore cannot prove that a key is not
 * shared. The planner never deletes a key merely because its row is readable.
 */

export type OwnerType = 'profile' | 'author' | 'document'

export interface ImageRow {
  id: string
  key: string | null
  url: string | null
  type: string | null
  user_id: string | null
  owner_id: string | null
  owner_type: string | null
}

export interface FileRow {
  id: string
  key: string | null
  user_id: string | null
}

export interface DocumentFileReference {
  id: string
  file_id: string
  user_id: string
}

export interface OwnerObject {
  id: string
  user_id: string | null
  /** authors only: 'public' is a seeded/shared author */
  type?: string | null
}

export interface CleanupStore {
  imagesCreatedBy(userId: string): Promise<ImageRow[]>
  filesCreatedBy(userId: string): Promise<FileRow[]>
  owners(type: OwnerType, ids: string[]): Promise<OwnerObject[]>
  /** Every image row, regardless of owner, that references one of these keys. */
  imagesWithKeys(keys: string[]): Promise<Array<Pick<ImageRow, 'id' | 'key'>>>
  /** Every file row, regardless of owner, that references one of these keys. */
  filesWithKeys(keys: string[]): Promise<Array<FileRow>>
  /** Every document row referencing one of these file IDs. */
  documentsWithFileIds(fileIds: string[]): Promise<DocumentFileReference[]>
}

export type SkipReason =
  | 'not_created_by_user'
  | 'not_private'
  | 'no_key'
  | 'malformed_key'
  | 'default_asset'
  | 'unknown_owner_type'
  | 'owner_unresolved'
  | 'owner_not_user'
  | 'public_author'
  | 'shared_key'
  | 'referenced_by_file'
  | 'file_not_created_by_user'
  | 'file_no_key'
  | 'file_malformed_key'
  | 'file_default_asset'
  | 'file_shared_key'
  | 'file_referenced_by_image'

export interface SkippedStorage {
  kind: 'image' | 'file'
  rowId: string
  key: string | null
  reason: SkipReason
}

export interface StorageDeletionPlan {
  /** Deduplicated and sorted; safe to pass to UploadThing. */
  deletableKeys: string[]
  skipped: SkippedStorage[]
}

export interface PlanOptions {
  defaultAssetKeys?: ReadonlySet<string>
  defaultAssetUrlPrefixes?: readonly string[]
}

export const DEFAULT_ASSET_KEYS: ReadonlySet<string> = new Set<string>()
export const DEFAULT_ASSET_URL_PREFIXES: readonly string[] = ['/defaults/', '/default-']

const OWNER_TYPES: readonly OwnerType[] = ['profile', 'author', 'document']
const isOwnerType = (v: string | null): v is OwnerType =>
  v !== null && (OWNER_TYPES as readonly string[]).includes(v)
const wellFormedKey = (key: string) =>
  key.length > 0 && key === key.trim() && !/[\s/:\\]/.test(key)

/**
 * Build a read-only plan. Any query failure aborts the whole account deletion.
 * Cross-user documents referencing this user's file are fatal: deleting the auth
 * user would cascade through files -> documents and delete another user's data.
 */
export async function planAccountStorageDeletion(
  userId: string,
  store: CleanupStore,
  options: PlanOptions = {},
): Promise<StorageDeletionPlan> {
  if (typeof userId !== 'string' || userId.trim() === '') {
    throw new Error('planAccountStorageDeletion: userId is required')
  }

  const defaultKeys = options.defaultAssetKeys ?? DEFAULT_ASSET_KEYS
  const defaultPrefixes = options.defaultAssetUrlPrefixes ?? DEFAULT_ASSET_URL_PREFIXES
  const skipped: SkippedStorage[] = []
  const deletableKeys = new Set<string>()
  const skip = (kind: 'image' | 'file', rowId: string, key: string | null, reason: SkipReason) =>
    skipped.push({ kind, rowId, key, reason })
  const isDefault = (key: string, url: string | null = null) =>
    defaultKeys.has(key) || (url !== null && defaultPrefixes.some((prefix) => url.startsWith(prefix)))

  // -------------------------------------------------------------------------
  // Images: only private rows demonstrably created by this user and attached
  // to an object this user owns (or currently unattached) are candidates.
  // -------------------------------------------------------------------------
  const fetchedImages = await store.imagesCreatedBy(userId)
  const imageCandidates: ImageRow[] = []
  for (const row of fetchedImages) {
    if (row.type !== 'private') skip('image', row.id, row.key, 'not_private')
    else if (row.user_id !== userId) skip('image', row.id, row.key, 'not_created_by_user')
    else if (!row.key) skip('image', row.id, row.key, 'no_key')
    else if (!wellFormedKey(row.key)) skip('image', row.id, row.key, 'malformed_key')
    else if (isDefault(row.key, row.url)) skip('image', row.id, row.key, 'default_asset')
    else imageCandidates.push(row)
  }

  const idsByType: Record<OwnerType, Set<string>> = {
    profile: new Set(), author: new Set(), document: new Set(),
  }
  for (const row of imageCandidates) {
    if (row.owner_type && isOwnerType(row.owner_type) && row.owner_id) {
      idsByType[row.owner_type].add(row.owner_id)
    }
  }

  const ownerMap = new Map<string, OwnerObject>()
  for (const type of OWNER_TYPES) {
    if (!idsByType[type].size) continue
    for (const owner of await store.owners(type, [...idsByType[type]])) {
      ownerMap.set(`${type}:${owner.id}`, owner)
    }
  }

  const eligibleImages: ImageRow[] = []
  for (const row of imageCandidates) {
    if (row.owner_type === null && row.owner_id === null) {
      eligibleImages.push(row) // detached image created by this user
      continue
    }
    if (!row.owner_type || !isOwnerType(row.owner_type)) {
      skip('image', row.id, row.key, 'unknown_owner_type')
      continue
    }
    if (!row.owner_id) {
      skip('image', row.id, row.key, 'owner_unresolved')
      continue
    }
    const owner = ownerMap.get(`${row.owner_type}:${row.owner_id}`)
    if (!owner) {
      skip('image', row.id, row.key, 'owner_unresolved')
      continue
    }
    if (row.owner_type === 'author' && owner.type !== 'private') {
      skip('image', row.id, row.key, 'public_author')
      continue
    }
    if (owner.user_id !== userId) {
      skip('image', row.id, row.key, 'owner_not_user')
      continue
    }
    eligibleImages.push(row)
  }

  // -------------------------------------------------------------------------
  // Files: all files created by this user are candidates, but their storage key
  // is deletable only when every referencing file row belongs to this user,
  // no image row reuses the key, and every document FK reference belongs to
  // this user. A foreign document reference aborts account deletion entirely:
  // the database FK is ON DELETE CASCADE and would otherwise delete that doc.
  // -------------------------------------------------------------------------
  const fetchedFiles = await store.filesCreatedBy(userId)
  const fileCandidates: FileRow[] = []
  for (const row of fetchedFiles) {
    if (row.user_id !== userId) skip('file', row.id, row.key, 'file_not_created_by_user')
    else if (!row.key) skip('file', row.id, row.key, 'file_no_key')
    else if (!wellFormedKey(row.key)) skip('file', row.id, row.key, 'file_malformed_key')
    else if (isDefault(row.key)) skip('file', row.id, row.key, 'file_default_asset')
    else fileCandidates.push(row)
  }

  const fileKeys = [...new Set(fileCandidates.map((row) => row.key as string))]
  const fileIds = [...new Set(fileCandidates.map((row) => row.id))]
  const [allFileRowsForKeys, docsForFiles, imageRowsForFileKeys] = fileKeys.length
    ? await Promise.all([
        store.filesWithKeys(fileKeys),
        store.documentsWithFileIds(fileIds),
        store.imagesWithKeys(fileKeys),
      ])
    : [[], [], []]

  const candidateFileIds = new Set(fileIds)
  const candidateFileKeys = new Set(fileKeys)

  const foreignDocumentRefs = docsForFiles.filter(
    (doc) => candidateFileIds.has(doc.file_id) && doc.user_id !== userId,
  )
  if (foreignDocumentRefs.length > 0) {
    throw new Error(
      `Unsafe account deletion: ${foreignDocumentRefs.length} document(s) owned by another user reference this user's files. ` +
      'The files -> documents ON DELETE CASCADE would delete another user\'s data.',
    )
  }

  const fileKeysWithForeignRows = new Set<string>()
  for (const row of allFileRowsForKeys) {
    if (row.key && candidateFileKeys.has(row.key) && row.user_id !== userId) {
      fileKeysWithForeignRows.add(row.key)
    }
  }
  const fileKeysUsedByImages = new Set<string>()
  for (const row of imageRowsForFileKeys) {
    if (row.key && candidateFileKeys.has(row.key)) fileKeysUsedByImages.add(row.key)
  }

  const safeFileKeys = new Set<string>()
  for (const row of fileCandidates) {
    const key = row.key as string
    if (fileKeysWithForeignRows.has(key)) skip('file', row.id, key, 'file_shared_key')
    else if (fileKeysUsedByImages.has(key)) skip('file', row.id, key, 'file_referenced_by_image')
    else safeFileKeys.add(key)
  }

  // -------------------------------------------------------------------------
  // Whole-database reference checks for eligible images. Any file row sharing
  // an image key makes it non-deletable. Likewise, any image row outside the
  // eligible set sharing a key makes it non-deletable.
  // -------------------------------------------------------------------------
  const imageKeys = [...new Set(eligibleImages.map((row) => row.key as string))]
  const eligibleImageIds = new Set(eligibleImages.map((row) => row.id))
  const [allImagesForKeys, allFilesForImageKeys] = imageKeys.length
    ? await Promise.all([store.imagesWithKeys(imageKeys), store.filesWithKeys(imageKeys)])
    : [[], []]

  const sharedImageKeys = new Set<string>()
  const imageKeysUsedByFiles = new Set<string>()
  for (const row of allImagesForKeys) {
    if (row.key && !eligibleImageIds.has(row.id)) sharedImageKeys.add(row.key)
  }
  for (const row of allFilesForImageKeys) {
    if (row.key) imageKeysUsedByFiles.add(row.key)
  }

  for (const row of eligibleImages) {
    const key = row.key as string
    if (sharedImageKeys.has(key)) skip('image', row.id, key, 'shared_key')
    else if (imageKeysUsedByFiles.has(key)) skip('image', row.id, key, 'referenced_by_file')
    else deletableKeys.add(key)
  }

  for (const key of safeFileKeys) deletableKeys.add(key)

  return { deletableKeys: [...deletableKeys].sort(), skipped }
}
