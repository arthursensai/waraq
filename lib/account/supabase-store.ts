import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  CleanupStore,
  DocumentFileReference,
  FileRow,
  ImageRow,
  OwnerObject,
  OwnerType,
} from './storage-cleanup'

const PAGE = 1000 // PostgREST default max rows per request
const CHUNK = 100 // keep .in() URLs bounded
const IMAGE_COLUMNS = 'id,key,url,type,user_id,owner_id,owner_type'
const FILE_COLUMNS = 'id,key,user_id'
const OWNER_SOURCES: Record<OwnerType, { table: string; columns: string }> = {
  profile: { table: 'profiles', columns: 'id,user_id' },
  author: { table: 'authors', columns: 'id,user_id,type' },
  document: { table: 'documents', columns: 'id,user_id' },
}

type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>

async function allPages<T>(
  what: string,
  fetchPage: (from: number, to: number) => Page<T>,
): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await fetchPage(from, from + PAGE - 1)
    if (error) throw new Error(`${what}: ${error.message}`) // never accept partial data
    out.push(...(data ?? []))
    if (!data || data.length < PAGE) return out
  }
}

const chunks = <T,>(values: T[], size = CHUNK): T[][] =>
  Array.from({ length: Math.ceil(values.length / size) }, (_, index) =>
    values.slice(index * size, (index + 1) * size),
  )

/**
 * `admin` MUST be the service-role client returned by createAdminClient().
 * Passing the signed-in user's client would hide other users' references.
 */
export function createSupabaseCleanupStore(admin: SupabaseClient): CleanupStore {
  return {
    imagesCreatedBy: (userId) =>
      allPages<ImageRow>('images by creator', (from, to) =>
        admin.from('images').select(IMAGE_COLUMNS).eq('user_id', userId)
          .order('id').range(from, to) as unknown as Page<ImageRow>),

    filesCreatedBy: (userId) =>
      allPages<FileRow>('files by creator', (from, to) =>
        admin.from('files').select(FILE_COLUMNS).eq('user_id', userId)
          .order('id').range(from, to) as unknown as Page<FileRow>),

    async owners(type, ids) {
      const source = OWNER_SOURCES[type]
      const out: OwnerObject[] = []
      for (const part of chunks(ids)) {
        out.push(...await allPages<OwnerObject>(`${source.table} owners`, (from, to) =>
          admin.from(source.table).select(source.columns).in('id', part)
            .order('id').range(from, to) as unknown as Page<OwnerObject>))
      }
      return out
    },

    async imagesWithKeys(keys) {
      const out: Array<Pick<ImageRow, 'id' | 'key'>> = []
      for (const part of chunks(keys)) {
        out.push(...await allPages<Pick<ImageRow, 'id' | 'key'>>('images by key', (from, to) =>
          admin.from('images').select('id,key').in('key', part)
            .order('id').range(from, to) as unknown as Page<Pick<ImageRow, 'id' | 'key'>>))
      }
      return out
    },

    async filesWithKeys(keys) {
      const out: FileRow[] = []
      for (const part of chunks(keys)) {
        out.push(...await allPages<FileRow>('files by key', (from, to) =>
          admin.from('files').select(FILE_COLUMNS).in('key', part)
            .order('id').range(from, to) as unknown as Page<FileRow>))
      }
      return out
    },

    async documentsWithFileIds(fileIds) {
      const out: DocumentFileReference[] = []
      for (const part of chunks(fileIds)) {
        out.push(...await allPages<DocumentFileReference>('documents by file id', (from, to) =>
          admin.from('documents').select('id,file_id,user_id').in('file_id', part)
            .order('id').range(from, to) as unknown as Page<DocumentFileReference>))
      }
      return out
    },
  }
}
