import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { npsResponses, organizations, profiles } from '@/lib/db/schema'
import { desc, eq } from 'drizzle-orm'
import { requireMasterFast } from '@/lib/auth/session'

export async function GET() {
  try {
    await requireMasterFast()

    const rows = await db
      .select({
        id:               npsResponses.id,
        organizationId:   npsResponses.organizationId,
        organizationName: organizations.name,
        userId:           npsResponses.userId,
        userName:         profiles.fullName,
        score:            npsResponses.score,
        comment:          npsResponses.comment,
        dismissed:        npsResponses.dismissed,
        createdAt:        npsResponses.createdAt,
      })
      .from(npsResponses)
      .leftJoin(organizations, eq(organizations.id, npsResponses.organizationId))
      .leftJoin(profiles, eq(profiles.id, npsResponses.userId))
      .orderBy(desc(npsResponses.createdAt))
      .limit(200)

    return NextResponse.json(rows.map(r => ({
      id:                r.id,
      organization_id:   r.organizationId,
      organization_name: r.organizationName,
      user_id:           r.userId,
      user_name:         r.userName,
      score:             r.score,
      comment:           r.comment,
      dismissed:         r.dismissed,
      created_at:        r.createdAt,
    })))
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED' || (error as Error).message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 403 })
    }
    console.error('[GET /api/admin/feedback/nps]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
