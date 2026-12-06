import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { ME, emptyDb, img, makeStore } from '@/lib/account/__fixtures__/fakes'

const h = vi.hoisted(() => ({
  user: { id: 'user-me' } as { id: string } | null,
  store: null as unknown,
  deletedUsers: [] as string[],
  deletedKeys: [] as string[][],
  uploadThingSuccess: true,
}))

vi.mock('@/handlers/checkAuth', () => ({
  checkAuth: (handler: (args: { user: { id: string } }) => unknown) =>
    async () => handler({ user: h.user as { id: string } }),
}))
vi.mock('@/lib/supabase/server', () => ({
  createAdminClient: () => ({
    auth: { admin: { deleteUser: async (id: string) => { h.deletedUsers.push(id); return { error: null } } } },
  }),
}))
vi.mock('@/lib/uploadThing', () => ({
  default: {
    deleteFiles: async (keys: string[]) => {
      h.deletedKeys.push(keys)
      return { success: h.uploadThingSuccess }
    },
  },
}))
vi.mock('@/lib/account/supabase-store', () => ({
  createSupabaseCleanupStore: () => h.store,
}))

import { DELETE } from './route'

const makeRequest = () =>
  new NextRequest('http://localhost/api/account', { method: 'DELETE' })

beforeEach(() => {
  h.user = { id: ME }
  h.deletedUsers = []
  h.deletedKeys = []
  h.uploadThingSuccess = true
  const db = emptyDb()
  db.images.push(img({ id: 'image', key: 'image-key' }))
  db.files.push({ id: 'file', key: 'pdf-key', user_id: ME })
  h.store = makeStore(db)
})

describe('DELETE /api/account integration', () => {
  it('uses the verified user id and deletes image + document file keys after Auth deletion', async () => {
    const response = await DELETE(makeRequest(), {})
    expect(response.status).toBe(200)
    expect(h.deletedUsers).toEqual([ME])
    expect(h.deletedKeys).toEqual([['image-key', 'pdf-key']])
  })

  it('does not delete Auth or UploadThing if planning detects a cross-user document reference', async () => {
    const db = emptyDb()
    db.files.push({ id: 'file', key: 'pdf-key', user_id: ME })
    db.documents.push({ id: 'foreign-doc', user_id: 'someone-else', file_id: 'file' })
    h.store = makeStore(db)
    const response = await DELETE(makeRequest(), {})
    expect(response.status).toBe(500)
    expect(h.deletedUsers).toEqual([])
    expect(h.deletedKeys).toEqual([])
  })

  it('reports UploadThing failure without pretending the files were deleted', async () => {
    h.uploadThingSuccess = false
    const response = await DELETE(makeRequest(), {})
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.storage.failed).toBe(2)
    expect(body.storage.deleted).toBe(0)
  })
})
