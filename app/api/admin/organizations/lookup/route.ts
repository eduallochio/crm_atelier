import { NextResponse } from 'next/server'
import { requireMasterFast } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { organizations, profiles } from '@/lib/db/schema'
import { and, eq } from 'drizzle-orm'
import { logServerError } from '@/lib/log-error'

// GET — lista enxuta de organizações (id, nome, dona) para popular comboboxes
// de busca no admin, como o seletor de organização em /admin/emails.
// Deliberadamente mais leve que GET /api/admin/organizations (que agrega
// várias métricas via subqueries correlacionadas) — aqui não precisamos de
// nenhuma métrica, só identificar a organização.
export async function GET() {
  try {
    await requireMasterFast()

    // A condição isOwner precisa estar no JOIN, não num WHERE depois —
    // colocá-la no WHERE depois de um LEFT JOIN vira um INNER JOIN
    // disfarçado (profiles.isOwner vem NULL para a linha sem match, que
    // nunca bate com true), escondendo silenciosamente qualquer
    // organização sem profile de dono (deletado/órfão) da lista
    const rows = await db
      .select({
        id:        organizations.id,
        name:      organizations.name,
        plan:      organizations.plan,
        ownerName: profiles.fullName,
      })
      .from(organizations)
      .leftJoin(profiles, and(eq(profiles.organizationId, organizations.id), eq(profiles.isOwner, true)))
      .orderBy(organizations.name)

    return NextResponse.json(rows)
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED' || (error as Error).message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 403 })
    }
    logServerError('[GET /api/admin/organizations/lookup]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
