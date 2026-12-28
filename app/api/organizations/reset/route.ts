import { NextResponse } from 'next/server'
import { sql } from 'drizzle-orm'
import { requireAuth } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { resetModules, expandDependencies, type ResetModule } from '@/lib/data-reset'
import { logServerError } from '@/lib/log-error'

const VALID_MODULES: ResetModule[] = ['orders', 'clients', 'services', 'financial', 'inventory', 'suppliers']

export async function POST(request: Request) {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    organizationId = user.organizationId

    // Ação irreversível em massa — exige dono da organização, não basta
    // ter permissão de módulo (assertPermission) como no CRUD normal.
    if (!user.isOwner) {
      return NextResponse.json({ error: 'Apenas o dono da organização pode resetar dados' }, { status: 403 })
    }

    const body = await request.json()
    const requested: unknown = body?.modules
    if (!Array.isArray(requested) || requested.length === 0) {
      return NextResponse.json({ error: 'Selecione ao menos um módulo' }, { status: 400 })
    }
    if (!requested.every((m) => VALID_MODULES.includes(m))) {
      return NextResponse.json({ error: 'Módulo inválido' }, { status: 400 })
    }

    const modules = requested as ResetModule[]
    const expandedModules = expandDependencies(modules)

    await db.transaction(async (tx) => {
      // O pool global usa statement_timeout de 15s (lib/db/index.ts) para
      // proteger contra queries travadas sob carga serverless — mas um reset
      // em massa numa organização com muito histórico pode legitimamente
      // levar mais que isso. SET LOCAL vale só para esta transação, revertendo
      // sozinho ao fim dela, sem afetar as outras conexões do pool.
      await tx.execute(sql`SET LOCAL statement_timeout = '120s'`)
      await resetModules(tx, user.organizationId, modules, { userId: user.id, userEmail: user.email })
    })

    return NextResponse.json({ expandedModules })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED') {
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    }
    if ((error as Error).message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })
    }
    logServerError('[POST /api/organizations/reset]', error, undefined, organizationId)
    console.error('[POST /api/organizations/reset]', error)
    return NextResponse.json({ error: 'Erro ao resetar dados. Nenhuma alteração foi feita.' }, { status: 500 })
  }
}
