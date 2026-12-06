import { describe, expect, it } from 'vitest'
import { planAccountStorageDeletion } from './storage-cleanup'
import { BOB, ME, emptyDb, img, makeStore } from './__fixtures__/fakes'

describe('planAccountStorageDeletion', () => {
  it('deletes only owned private images and owned document files', async () => {
    const db = emptyDb()
    db.profiles.push({ id: 'profile-me', user_id: ME }, { id: 'profile-bob', user_id: BOB })
    db.images.push(
      img({ id: 'mine', key: 'image-mine', owner_type: 'profile', owner_id: 'profile-me' }),
      img({ id: 'bob', key: 'image-bob', user_id: BOB, owner_type: 'profile', owner_id: 'profile-bob' }),
      img({ id: 'public', key: 'seed-public', type: 'public', user_id: null }),
    )
    db.files.push(
      { id: 'file-me', key: 'pdf-me', user_id: ME },
      { id: 'file-bob', key: 'pdf-bob', user_id: BOB },
    )
    db.documents.push({ id: 'doc-me', user_id: ME, file_id: 'file-me' })

    const plan = await planAccountStorageDeletion(
      ME,
      makeStore(db, { ignoreCreatorFilter: true }),
    )
    expect(plan.deletableKeys).toEqual(['image-mine', 'pdf-me'])
    expect(plan.skipped.map((row) => row.reason)).toContain('not_created_by_user')
    expect(plan.skipped.map((row) => row.reason)).toContain('not_private')
  })

  it('never deletes an image whose key is also used by a files row', async () => {
    const db = emptyDb()
    db.images.push(img({ id: 'image', key: 'same-key' }))
    db.files.push({ id: 'file', key: 'same-key', user_id: ME })
    const plan = await planAccountStorageDeletion(ME, makeStore(db))
    expect(plan.deletableKeys).toEqual([])
    expect(plan.skipped.map((row) => row.reason)).toContain('referenced_by_file')
    expect(plan.skipped.map((row) => row.reason)).toContain('file_referenced_by_image')
  })

  it('keeps an image attached to a missing owner', async () => {
    const db = emptyDb()
    db.images.push(img({ id: 'dangling', key: 'dangling-key', owner_type: 'author', owner_id: 'missing-author' }))
    const plan = await planAccountStorageDeletion(ME, makeStore(db))
    expect(plan.deletableKeys).toEqual([])
    expect(plan.skipped[0].reason).toBe('owner_unresolved')
  })

  it('keeps keys shared by multiple users', async () => {
    const db = emptyDb()
    db.images.push(img({ id: 'mine', key: 'shared' }), img({ id: 'bob', key: 'shared', user_id: BOB }))
    const plan = await planAccountStorageDeletion(ME, makeStore(db))
    expect(plan.deletableKeys).toEqual([])
    expect(plan.skipped.map((row) => row.reason)).toContain('shared_key')
  })

  it('keeps public author photos and built-in assets', async () => {
    const db = emptyDb()
    db.authors.push({ id: 'public-author', user_id: null, type: 'public' })
    db.images.push(
      img({ id: 'seed', key: 'seed-key', type: 'public', user_id: null, owner_type: 'author', owner_id: 'public-author' }),
      img({ id: 'default', key: 'default-key' }),
    )
    const plan = await planAccountStorageDeletion(
      ME,
      makeStore(db, { ignoreCreatorFilter: true }),
      { defaultAssetKeys: new Set(['default-key']) },
    )
    expect(plan.deletableKeys).toEqual([])
    expect(plan.skipped.map((row) => row.reason)).toContain('not_private')
    expect(plan.skipped.map((row) => row.reason)).toContain('default_asset')
  })

  it('aborts account deletion planning if a foreign document references this user\'s file', async () => {
    const db = emptyDb()
    db.files.push({ id: 'file-me', key: 'pdf-me', user_id: ME })
    db.documents.push({ id: 'doc-bob', user_id: BOB, file_id: 'file-me' })
    await expect(planAccountStorageDeletion(ME, makeStore(db))).rejects.toThrow(/another user's data/)
  })

  it('keeps a file key if another user has a file row with the same key', async () => {
    const db = emptyDb()
    db.files.push({ id: 'file-me', key: 'shared-pdf', user_id: ME }, { id: 'file-bob', key: 'shared-pdf', user_id: BOB })
    const plan = await planAccountStorageDeletion(ME, makeStore(db))
    expect(plan.deletableKeys).toEqual([])
    expect(plan.skipped.map((row) => row.reason)).toContain('file_shared_key')
  })

  it('fails closed when the service-role query fails', async () => {
    const db = emptyDb()
    const store = makeStore(db)
    store.filesCreatedBy = async () => { throw new Error('database unavailable') }
    await expect(planAccountStorageDeletion(ME, store)).rejects.toThrow('database unavailable')
  })
})
