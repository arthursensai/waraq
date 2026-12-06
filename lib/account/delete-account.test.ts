import { describe, expect, it } from 'vitest'
import { handleDeleteAccount, type DeleteAccountDeps } from './delete-account'
import { ME, emptyDb, img, makeStore } from './__fixtures__/fakes'

function makeDeps(overrides: Partial<DeleteAccountDeps> = {}) {
  const events: string[] = []
  const storage: string[][] = []
  const db = emptyDb()
  db.images.push(img({ id: 'image-me', key: 'image-me-key' }))
  db.files.push({ id: 'file-me', key: 'file-me-key', user_id: ME })
  const deps: DeleteAccountDeps = {
    userId: ME,
    store: makeStore(db),
    deleteAccount: async () => { events.push('delete-account') },
    deleteStorageKeys: async (keys) => { events.push('storage'); storage.push(keys) },
    ...overrides,
  }
  return { deps, events, storage }
}

describe('handleDeleteAccount', () => {
  it('plans first, deletes auth user second, and removes both image and PDF keys last', async () => {
    const { deps, events, storage } = makeDeps({
      store: {
        ...makeStore(emptyDb()),
        imagesCreatedBy: async () => { events.push('plan-images'); return [img({ id: 'i', key: 'image-key' })] },
        filesCreatedBy: async () => { events.push('plan-files'); return [{ id: 'f', key: 'pdf-key', user_id: ME }] },
      },
    })
    const result = await handleDeleteAccount(deps)
    expect(result.status).toBe(200)
    expect(events.slice(0, 2)).toEqual(['plan-images', 'plan-files'])
    expect(events[2]).toBe('delete-account')
    expect(storage).toEqual([['image-key', 'pdf-key']])
  })

  it('does not delete the account if the ownership plan fails', async () => {
    const { deps, events, storage } = makeDeps({
      store: { ...makeStore(emptyDb()), imagesCreatedBy: async () => { throw new Error('RLS/service failure') } },
    })
    const result = await handleDeleteAccount(deps)
    expect(result.status).toBe(500)
    expect(events).toEqual([])
    expect(storage).toEqual([])
  })

  it('does not delete storage if Auth deletion fails', async () => {
    const { deps, events, storage } = makeDeps({
      deleteAccount: async () => { events.push('delete-account'); throw new Error('Auth error') },
    })
    const result = await handleDeleteAccount(deps)
    expect(result.status).toBe(500)
    expect(events).toEqual(['delete-account'])
    expect(storage).toEqual([])
  })

  it('aborts before Auth deletion when a foreign document references the user file', async () => {
    const { deps, events, storage } = makeDeps({
      store: {
        ...makeStore(emptyDb()),
        filesCreatedBy: async () => [{ id: 'f', key: 'pdf-key', user_id: ME }],
        documentsWithFileIds: async () => [{ id: 'foreign-doc', file_id: 'f', user_id: 'another-user' }],
      },
    })
    const result = await handleDeleteAccount(deps)
    expect(result.status).toBe(500)
    expect(events).toEqual([])
    expect(storage).toEqual([])
  })

  it('continues with later batches after one UploadThing batch fails', async () => {
    const { deps } = makeDeps({
      store: {
        ...makeStore(emptyDb()),
        imagesCreatedBy: async () => Array.from({ length: 120 }, (_, i) => img({ id: `i${i}`, key: `image-${i}` })),
      },
    })
    const sizes: number[] = []
    let batch = 0
    deps.deleteStorageKeys = async (keys) => {
      sizes.push(keys.length)
      if (++batch === 2) throw new Error('UploadThing error')
    }
    const result = await handleDeleteAccount(deps)
    expect(sizes).toEqual([50, 50, 20])
    expect(result.body.storage).toEqual({ deleted: 70, failed: 50, skipped: 0 })
  })
})
