import { planAccountStorageDeletion, type CleanupStore, type PlanOptions } from './storage-cleanup'

export interface DeleteAccountDeps {
  /** ID from the already-verified checkAuth user; never from request input. */
  userId: string
  /** Service-role backed. */
  store: CleanupStore
  /** Deletes the Auth user; database ON DELETE CASCADE handles owned rows. */
  deleteAccount(userId: string): Promise<void>
  /** Must reject or report failure if UploadThing did not delete the keys. */
  deleteStorageKeys(keys: string[]): Promise<void>
  planOptions?: PlanOptions
  log?: (message: string, extra?: Record<string, unknown>) => void
}

const STORAGE_BATCH = 50
export interface HandlerResult { status: number; body: Record<string, unknown> }

/**
 * Order: plan all image + document-file keys -> delete auth user -> best-effort
 * UploadThing cleanup. A planning failure aborts BEFORE account deletion.
 */
export async function handleDeleteAccount(deps: DeleteAccountDeps): Promise<HandlerResult> {
  const log = deps.log ?? (() => {})
  if (!deps.userId || !deps.userId.trim()) {
    return { status: 401, body: { error: 'Not authenticated' } }
  }

  let plan
  try {
    plan = await planAccountStorageDeletion(deps.userId, deps.store, deps.planOptions)
  } catch (error) {
    log('account deletion aborted: storage ownership/reference check failed', { error: String(error) })
    return {
      status: 500,
      body: { error: 'Could not safely verify your stored files. Your account was not deleted.' },
    }
  }

  try {
    await deps.deleteAccount(deps.userId)
  } catch (error) {
    log('account deletion failed; storage untouched', { error: String(error) })
    return { status: 500, body: { error: 'Account deletion failed. No stored files were deleted.' } }
  }

  let deleted = 0
  let failed = 0
  for (let index = 0; index < plan.deletableKeys.length; index += STORAGE_BATCH) {
    const batch = plan.deletableKeys.slice(index, index + STORAGE_BATCH)
    try {
      await deps.deleteStorageKeys(batch)
      deleted += batch.length
    } catch (error) {
      failed += batch.length
      log('UploadThing storage batch failed after account deletion', { error: String(error), size: batch.length })
    }
  }

  const skippedByReason: Record<string, number> = {}
  for (const item of plan.skipped) {
    skippedByReason[item.reason] = (skippedByReason[item.reason] ?? 0) + 1
  }
  log('account deleted', { deleted, failed, skippedByReason })

  return {
    status: 200,
    body: { ok: true, storage: { deleted, failed, skipped: plan.skipped.length } },
  }
}
