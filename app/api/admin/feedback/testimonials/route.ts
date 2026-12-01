import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { testimonialSubmissions, organizations, profiles } from '@/lib/db/schema'
import { desc, eq } from 'drizzle-orm'
import { requireMasterFast } from '@/lib/auth/session'

export async function GET() {
  try {
    await requireMasterFast()

    const rows = await db
      .select({
        id:               testimonialSubmissions.id,
        organizationId:   testimonialSubmissions.organizationId,
        organizationName: organizations.name,
        userId:           testimonialSubmissions.userId,
        userName:         profiles.fullName,
        text:             testimonialSubmissions.text,
        status:           testimonialSubmissions.status,
        reviewedAt:       testimonialSubmissions.reviewedAt,
        createdAt:        testimonialSubmissions.createdAt,
        manualName:       testimonialSubmissions.manualName,
        manualLogoUrl:    testimonialSubmissions.manualLogoUrl,
      })
      .from(testimonialSubmissions)
      .leftJoin(organizations, eq(organizations.id, testimonialSubmissions.organizationId))
      .leftJoin(profiles, eq(profiles.id, testimonialSubmissions.userId))
      .orderBy(desc(testimonialSubmissions.createdAt))
      .limit(200)

    return NextResponse.json(rows.map(r => ({
      id:                r.id,
      organization_id:   r.organizationId,
      organization_name: r.organizationName,
      user_id:           r.userId,
      user_name:         r.userName,
      text:              r.text,
      status:            r.status,
      reviewed_at:       r.reviewedAt,
      created_at:        r.createdAt,
      manual_name:       r.manualName,
      manual_logo_url:   r.manualLogoUrl,
    })))
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED' || (error as Error).message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 403 })
    }
    console.error('[GET /api/admin/feedback/testimonials]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
