import type {
  CleanupStore,
  DocumentFileReference,
  FileRow,
  ImageRow,
  OwnerObject,
  OwnerType,
} from '../storage-cleanup'

export const ME = 'user-me'
export const BOB = 'user-bob'
export const CAROL = 'user-carol'

export interface Db {
  images: ImageRow[]
  files: Array<FileRow>
  profiles: OwnerObject[]
  authors: OwnerObject[]
  documents: Array<OwnerObject & { file_id?: string }>
}

export const emptyDb = (): Db => ({ images: [], files: [], profiles: [], authors: [], documents: [] })
let seq = 0
export const img = (overrides: Partial<ImageRow> = {}): ImageRow => ({
  id: `img-${++seq}`,
  key: `key-${seq}`,
  url: `https://utfs.io/f/key-${seq}`,
  type: 'private',
  user_id: ME,
  owner_id: null,
  owner_type: null,
  ...overrides,
})

export function makeStore(db: Db, options: { ignoreCreatorFilter?: boolean } = {}): CleanupStore & { calls: string[] } {
  const calls: string[] = []
  const owners: Record<OwnerType, OwnerObject[]> = {
    profile: db.profiles,
    author: db.authors,
    document: db.documents,
  }
  return {
    calls,
    async imagesCreatedBy(userId) {
      calls.push('imagesCreatedBy')
      return db.images.filter((row) => options.ignoreCreatorFilter || row.user_id === userId).map((row) => ({ ...row }))
    },
    async filesCreatedBy(userId) {
      calls.push('filesCreatedBy')
      return db.files.filter((row) => options.ignoreCreatorFilter || row.user_id === userId).map((row) => ({ ...row }))
    },
    async owners(type, ids) {
      calls.push(`owners:${type}`)
      return owners[type].filter((row) => ids.includes(row.id)).map((row) => ({ ...row }))
    },
    async imagesWithKeys(keys) {
      calls.push('imagesWithKeys')
      return db.images.filter((row) => row.key !== null && keys.includes(row.key)).map(({ id, key }) => ({ id, key }))
    },
    async filesWithKeys(keys) {
      calls.push('filesWithKeys')
      return db.files.filter((row) => row.key !== null && keys.includes(row.key)).map((row) => ({ ...row }))
    },
    async documentsWithFileIds(fileIds) {
      calls.push('documentsWithFileIds')
      return db.documents
        .filter((row) => row.file_id !== undefined && fileIds.includes(row.file_id))
        .map((row) => ({ id: row.id, file_id: row.file_id as string, user_id: row.user_id as string }))
    },
  }
}
