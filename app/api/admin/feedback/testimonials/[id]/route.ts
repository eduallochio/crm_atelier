import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { testimonialSubmissions, organizations, adminSystemSettings } from '@/lib/db/schema'
import { eq } from 'drizzle-orm'
import { requireMasterFast } from '@/lib/auth/session'

const TESTIMONIALS_KEY = 'testimonials_json'

type TestimonialEntry = { id: string; name: string; role: string; text: string; instagram?: string; city?: string; logoUrl?: string }
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

async function readTestimonialsList(tx: Tx): Promise<TestimonialEntry[]> {
  const [row] = await tx
    .select({ value: adminSystemSettings.value })
    .from(adminSystemSettings)
    .where(eq(adminSystemSettings.key, TESTIMONIALS_KEY))
    .limit(1)
  try { return row?.value ? JSON.parse(row.value) : [] } catch { return [] }
}

async function writeTestimonialsList(tx: Tx, list: TestimonialEntry[], adminEmail: string | null) {
  await tx
    .insert(adminSystemSettings)
    .values({ key: TESTIMONIALS_KEY, value: JSON.stringify(list), updatedBy: adminEmail })
    .onConflictDoUpdate({
      target: adminSystemSettings.key,
      set: { value: JSON.stringify(list), updatedAt: new Date(), updatedBy: adminEmail },
    })
}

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
      .select({
        id: testimonialSubmissions.id,
        text: testimonialSubmissions.text,
        organizationId: testimonialSubmissions.organizationId,
        manualName: testimonialSubmissions.manualName,
        manualInstagram: testimonialSubmissions.manualInstagram,
        manualCity: testimonialSubmissions.manualCity,
        manualLogoUrl: testimonialSubmissions.manualLogoUrl,
      })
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
        // Depoimento manual (sem organização vinculada, ex: os fixos
        // migrados de app/page.tsx) usa os campos manual_* direto; os
        // demais puxam de Configurações → Empresa no momento da aprovação
        const [org] = submission.organizationId
          ? await tx
              .select({ name: organizations.name, instagram: organizations.instagram, city: organizations.city, state: organizations.state, logoUrl: organizations.logoUrl })
              .from(organizations)
              .where(eq(organizations.id, submission.organizationId))
              .limit(1)
          : []

        const name = org?.name ?? submission.manualName ?? 'Cliente Meu Atelier Sistema'
        const handle = (org?.instagram ?? submission.manualInstagram)?.trim().replace(/^@/, '')
        const location = org ? [org.city, org.state].filter(Boolean).join(', ') : submission.manualCity
        const logoUrl = org?.logoUrl ?? submission.manualLogoUrl

        // "role" segue o mesmo padrão exibido nos depoimentos fixos
        // (@handle · Cidade, UF) — ver app/page.tsx
        const role = [handle ? `@${handle}` : null, location || null].filter(Boolean).join(' · ')

        let list = await readTestimonialsList(tx)
        // Troca a entrada anterior dessa MESMA submissão (por id, não por
        // nome — duas organizações podem ter nomes iguais ou cair no mesmo
        // fallback "Cliente Meu Atelier Sistema") em vez de acumular, pra não
        // crescer sem limite se o mesmo depoimento for aprovado de novo
        list = list.filter((item) => item.id !== submission.id)
        list.push({ id: submission.id, name, role, text: submission.text, instagram: handle || undefined, city: location || undefined, logoUrl: logoUrl || undefined })

        await writeTestimonialsList(tx, list, admin.email ?? null)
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

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requireMasterFast()
    const { id } = await params

    const [submission] = await db
      .select({ id: testimonialSubmissions.id })
      .from(testimonialSubmissions)
      .where(eq(testimonialSubmissions.id, id))
      .limit(1)

    if (!submission) {
      return NextResponse.json({ error: 'Depoimento não encontrado' }, { status: 404 })
    }

    await db.transaction(async (tx) => {
      // Tira do site imediatamente, se estiver publicado
      const list = await readTestimonialsList(tx)
      const filtered = list.filter((item) => item.id !== submission.id)
      if (filtered.length !== list.length) {
        await writeTestimonialsList(tx, filtered, admin.email ?? null)
      }

      await tx.delete(testimonialSubmissions).where(eq(testimonialSubmissions.id, id))
    })

    return new NextResponse(null, { status: 204 })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED' || (error as Error).message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 403 })
    }
    console.error('[DELETE /api/admin/feedback/testimonials/:id]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
