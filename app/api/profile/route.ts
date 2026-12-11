import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { profiles } from '@/lib/db/schema'
import { eq } from 'drizzle-orm'
import { createClient } from '@/lib/supabase/server'
import { logServerError } from '@/lib/log-error'

export async function GET() {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    organizationId = user.organizationId
    const supabase = await createClient()

    const [rows, { data: authData }] = await Promise.all([
      db
        .select({
          id:             profiles.id,
          organizationId: profiles.organizationId,
          fullName:       profiles.fullName,
          role:           profiles.role,
          isOwner:        profiles.isOwner,
          createdAt:      profiles.createdAt,
        })
        .from(profiles)
        .where(eq(profiles.id, user.id)),
      supabase.auth.getUser(),
    ])

    if (rows.length === 0) {
      return NextResponse.json({ error: 'Usuário não encontrado' }, { status: 404 })
    }

    const profile = rows[0]
    return NextResponse.json({
      id:         profile.id,
      // snake_case para compatibilidade com a página
      full_name:  profile.fullName ?? '',
      role:       profile.role,
      is_owner:   profile.isOwner,
      created_at: profile.createdAt,
      // email vem do Supabase Auth
      email:      authData.user?.email ?? '',
    })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED') {
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    }
    logServerError('[GET /api/profile]', error, undefined, organizationId); console.error('[GET /api/profile]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}

export async function PUT(request: Request) {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    organizationId = user.organizationId
    const body = await request.json()
    const supabase = await createClient()

    if (body.new_password) {
      if (!body.current_password) {
        return NextResponse.json({ error: 'Informe sua senha atual' }, { status: 400 })
      }

      // Reautentica com a senha atual antes de trocar — evita que alguém com
      // a sessão aberta (ex: aba esquecida) troque a senha sem saber a atual
      const { data: authData } = await supabase.auth.getUser()
      const { error: reauthError } = await supabase.auth.signInWithPassword({
        email:    authData.user?.email ?? '',
        password: body.current_password,
      })

      if (reauthError) {
        return NextResponse.json({ error: 'Senha atual incorreta' }, { status: 400 })
      }

      const { error: authError } = await supabase.auth.updateUser({
        password: body.new_password,
      })

      if (authError) {
        return NextResponse.json({ error: authError.message }, { status: 400 })
      }
    }

    const newName = body.full_name || user.name

    // Update full_name in Supabase Auth user_metadata
    await supabase.auth.updateUser({ data: { full_name: newName } })

    // Update full_name in profiles table
    const [row] = await db
      .update(profiles)
      .set({ fullName: newName })
      .where(eq(profiles.id, user.id))
      .returning({
        id:        profiles.id,
        fullName:  profiles.fullName,
        role:      profiles.role,
        createdAt: profiles.createdAt,
      })

    return NextResponse.json({
      id:         row.id,
      full_name:  row.fullName ?? '',
      role:       row.role,
      created_at: row.createdAt,
      email:      (await supabase.auth.getUser()).data.user?.email ?? '',
    })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED') {
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    }
    logServerError('[PUT /api/profile]', error, undefined, organizationId); console.error('[PUT /api/profile]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
