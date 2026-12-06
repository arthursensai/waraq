import { NextResponse } from 'next/server'
import { checkAuth } from '@/handlers/checkAuth'
import { createAdminClient } from '@/lib/supabase/server'
import utapi from '@/lib/uploadThing'
import { handleDeleteAccount } from '@/lib/account/delete-account'
import { createSupabaseCleanupStore } from '@/lib/account/supabase-store'

// DELETE /api/account — permanently deletes the verified signed-in user.
// The session client from checkAuth is intentionally not used for table reads:
// ownership/reference checks require complete visibility via service_role.
export const DELETE = checkAuth(async ({ user }) => {
  const admin = createAdminClient()

  const result = await handleDeleteAccount({
    userId: user.id,
    store: createSupabaseCleanupStore(admin),
    deleteAccount: async (userId) => {
      const { error } = await admin.auth.admin.deleteUser(userId)
      if (error) throw new Error(error.message)
    },
    deleteStorageKeys: async (keys) => {
      const { success } = await utapi.deleteFiles(keys)
      if (!success) throw new Error('UploadThing reported an unsuccessful deletion')
    },
    log: (message, extra) => console.warn(`[api/account] ${message}`, extra ?? ''),
  })

  return NextResponse.json(result.body, { status: result.status })
})
