import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { testimonialSubmissions } from '@/lib/db/schema'
import { eq, desc } from 'drizzle-orm'
import { logServerError } from '@/lib/log-error'

export async function GET() {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    organizationId = user.organizationId

    const [latest] = await db
      .select({
        text:      testimonialSubmissions.text,
        status:    testimonialSubmissions.status,
        createdAt: testimonialSubmissions.createdAt,
      })
      .from(testimonialSubmissions)
      .where(eq(testimonialSubmissions.organizationId, user.organizationId))
      .orderBy(desc(testimonialSubmissions.createdAt))
      .limit(1)

    return NextResponse.json(latest ?? null)
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED') {
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    }
    logServerError('[GET /api/testimonials]', error, undefined, organizationId)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    organizationId = user.organizationId
    if (user.impersonating) {
      return NextResponse.json({ error: 'Não disponível durante impersonation' }, { status: 403 })
    }
    const body = await request.json()

    const text = String(body.text ?? '').trim()
    if (text.length < 10) {
      return NextResponse.json({ error: 'Escreva um depoimento com pelo menos 10 caracteres' }, { status: 400 })
    }

    const [row] = await db
      .insert(testimonialSubmissions)
      .values({
        organizationId: user.organizationId,
        userId:         user.id,
        text,
        status:         'pending',
      })
      .returning()

    return NextResponse.json({
      text:       row.text,
      status:     row.status,
      created_at: row.createdAt,
    }, { status: 201 })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED') {
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    }
    logServerError('[POST /api/testimonials]', error, undefined, organizationId)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
