import { NextResponse } from 'next/server'
import { requireMasterFast } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { profiles } from '@/lib/db/schema'
import { eq, desc } from 'drizzle-orm'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { logServerError } from '@/lib/log-error'
import { listAllUsers } from '@/lib/supabase/list-all-users'

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  let organizationId: string | undefined
  try {
    await requireMasterFast()
    const { id } = await params
    organizationId = id

    const profileRows = await db
      .select({
        id: profiles.id,
        fullName: profiles.fullName,
        role: profiles.role,
        createdAt: profiles.createdAt,
        lastSeenAt: profiles.lastSeenAt,
      })
      .from(profiles)
      .where(eq(profiles.organizationId, id))
      .orderBy(desc(profiles.createdAt))

    // Get auth data (email, last_sign_in_at, banned) from Supabase auth
    const supabase = createServiceClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    )
    const users = await listAllUsers(supabase)
    const authMap: Record<string, { email: string; lastSignInAt: string | null; isActive: boolean; providers: string[] }> = {}
    for (const u of users) {
      // app_metadata.providers reflete os métodos de login vinculados
      // (email/senha, Google, etc.) — mesma fonte usada em
      // /api/admin/all-users, para as duas telas mostrarem o mesmo dado
      const providers = (u.app_metadata?.providers as string[] | undefined)
        ?? (u.app_metadata?.provider ? [u.app_metadata.provider] : [])
      authMap[u.id] = {
        email:        u.email ?? '',
        lastSignInAt: u.last_sign_in_at ?? null,
        isActive:     !u.banned_until || new Date(u.banned_until) < new Date(),
        providers:    providers.length > 0 ? providers : ['email'],
      }
    }

    const result = profileRows.map((p) => ({
      id:               p.id,
      email:            authMap[p.id]?.email ?? '',
      full_name:        p.fullName,
      role:             p.role,
      created_at:       p.createdAt,
      // last_seen_at (profiles, atualizado por requireAuth() em qualquer
      // navegação autenticada) reflete uso real — diferente de
      // last_sign_in_at (Supabase Auth), que só muda em novo login e pode
      // ficar "parado" por dias enquanto a sessão continua válida.
      last_seen_at:     p.lastSeenAt,
      last_sign_in_at:  authMap[p.id]?.lastSignInAt ?? null,
      is_active:        authMap[p.id]?.isActive ?? true,
      login_providers:  authMap[p.id]?.providers ?? ['email'],
    }))

    return NextResponse.json(result)
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED' || (error as Error).message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    logServerError('[GET /api/admin/organizations/:id/users]', error, undefined, organizationId); console.error('[GET /api/admin/organizations/:id/users]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
