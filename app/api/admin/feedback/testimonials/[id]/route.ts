import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { testimonialSubmissions, organizations, adminSystemSettings } from '@/lib/db/schema'
import { eq } from 'drizzle-orm'
import { requireMasterFast } from '@/lib/auth/session'

const TESTIMONIALS_KEY = 'testimonials_json'

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requireMasterFast()
    const { id } = await params
    const body = await request.json()

    if (body.status !== 'approved' && body.status !== 'rejected') {
      return NextResponse.json({ error: 'Status inválido' }, { status: 400 })
    }

    const [submission] = await db
      .select({ id: testimonialSubmissions.id, text: testimonialSubmissions.text, organizationId: testimonialSubmissions.organizationId })
      .from(testimonialSubmissions)
      .where(eq(testimonialSubmissions.id, id))
      .limit(1)

    if (!submission) {
      return NextResponse.json({ error: 'Depoimento não encontrado' }, { status: 404 })
    }

    await db.transaction(async (tx) => {
      await tx
        .update(testimonialSubmissions)
        .set({ status: body.status, reviewedAt: new Date() })
        .where(eq(testimonialSubmissions.id, id))

      if (body.status === 'approved') {
        const [org] = submission.organizationId
          ? await tx
              .select({ name: organizations.name, instagram: organizations.instagram, city: organizations.city, state: organizations.state, logoUrl: organizations.logoUrl })
              .from(organizations)
              .where(eq(organizations.id, submission.organizationId))
              .limit(1)
          : []

        const [row] = await tx
          .select({ value: adminSystemSettings.value })
          .from(adminSystemSettings)
          .where(eq(adminSystemSettings.key, TESTIMONIALS_KEY))
          .limit(1)

        let list: { name: string; role: string; text: string; instagram?: string; city?: string; logoUrl?: string }[] = []
        try { list = row?.value ? JSON.parse(row.value) : [] } catch { list = [] }

        // "role" segue o mesmo padrão exibido nos depoimentos fixos
        // (@handle · Cidade, UF) — ver app/page.tsx, figuras NETE Fashion e
        // Line Art Bordados
        const handle = org?.instagram?.trim().replace(/^@/, '')
        const location = [org?.city, org?.state].filter(Boolean).join(', ')
        const role = [handle ? `@${handle}` : null, location || null].filter(Boolean).join(' · ')

        // Troca a entrada anterior dessa organização em vez de acumular — evita
        // o array crescer sem limite se o mesmo depoimento for aprovado de novo
        // (ex: rejeitado, reenviado, aprovado outra vez)
        list = list.filter((item) => item.name !== (org?.name ?? 'Cliente Meu Atelier Sistema'))

        list.push({
          name: org?.name ?? 'Cliente Meu Atelier Sistema',
          role,
          text: submission.text,
          instagram: handle || undefined,
          city: location || undefined,
          logoUrl: org?.logoUrl || undefined,
        })

        await tx
          .insert(adminSystemSettings)
          .values({ key: TESTIMONIALS_KEY, value: JSON.stringify(list), updatedBy: admin.email ?? null })
          .onConflictDoUpdate({
            target: adminSystemSettings.key,
            set: { value: JSON.stringify(list), updatedAt: new Date(), updatedBy: admin.email ?? null },
          })
      }
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED' || (error as Error).message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 403 })
    }
    console.error('[PUT /api/admin/feedback/testimonials/:id]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
