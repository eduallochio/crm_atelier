import { NextRequest, NextResponse } from 'next/server'
import { requireMasterFast } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { organizations } from '@/lib/db/schema'
import { eq } from 'drizzle-orm'
import { addMonths, addYears, format } from 'date-fns'
import { logAdminAction } from '@/lib/admin-log'
import { logServerError } from '@/lib/log-error'

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  let organizationId: string | undefined
  try {
    const admin = await requireMasterFast()
    const { id } = await params
    organizationId = id
    // cycle só é usado no upgrade manual pra pro (ex: cliente pagou via Pix
    // direto, comprovante confirmado por WhatsApp — ver admin_error_logs,
    // chave Pix da conta Asaas instável) — opcional, default MONTHLY, pra
    // não quebrar nenhuma chamada existente que só manda { plan }
    const { plan, cycle: rawCycle } = await request.json()
    const cycle: 'MONTHLY' | 'YEARLY' = rawCycle === 'YEARLY' ? 'YEARLY' : 'MONTHLY'

    const validPlans = ['free', 'pro']
    if (!plan || !validPlans.includes(plan)) {
      return NextResponse.json({ error: 'Plano inválido' }, { status: 400 })
    }

    // Buscar org atual para log
    const orgRows = await db
      .select({
        name: organizations.name,
        plan: organizations.plan,
        firstPaymentConfirmedAt: organizations.firstPaymentConfirmedAt,
      })
      .from(organizations)
      .where(eq(organizations.id, id))
      .limit(1)

    if (orgRows.length === 0) {
      return NextResponse.json({ error: 'Organização não encontrada' }, { status: 404 })
    }

    const org = orgRows[0]
    const oldPlan = org.plan

    if (oldPlan === plan) {
      return NextResponse.json({ message: 'Plano já é o mesmo' })
    }

    const updateFields: Partial<typeof organizations.$inferInsert> = { plan, updatedAt: new Date() }
    let bonusCycles = 0

    if (plan === 'pro') {
      // Upgrade manual pra Pro (ex: pagamento confirmado fora do Asaas) —
      // sem isso a organização fica "Pro" sem subscriptionNextDueDate,
      // quebrando o contador de renovação do dashboard/sidebar e deixando
      // o asaasBillingType desalinhado com a origem real do pagamento.
      // Mesmo bônus automático de "2 meses pelo preço de 1" na 1ª
      // assinatura mensal da vida da organização usado no webhook do Asaas
      // (app/api/webhooks/asaas/route.ts, branch PAYMENT_CONFIRMED).
      const isFirstConfirmedPayment = !org.firstPaymentConfirmedAt
      bonusCycles = isFirstConfirmedPayment && cycle === 'MONTHLY' ? 1 : 0
      const now = new Date()
      const addCycle = cycle === 'YEARLY' ? addYears : addMonths
      updateFields.subscriptionStatus = 'active'
      updateFields.asaasBillingType = 'PIX'
      updateFields.asaasCycle = cycle
      updateFields.subscriptionNextDueDate = format(addCycle(now, 1 + bonusCycles), 'yyyy-MM-dd')
      if (isFirstConfirmedPayment) updateFields.firstPaymentConfirmedAt = now
    }

    await db
      .update(organizations)
      .set(updateFields)
      .where(eq(organizations.id, id))

    await logAdminAction({
      action: 'CHANGE_PLAN',
      resourceType: 'organization',
      resourceId: id,
      description: `Plano de "${org.name}" alterado de ${oldPlan} → ${plan}`
        + (plan === 'pro' ? ` (ciclo ${cycle}, ativação manual${bonusCycles > 0 ? ', bônus de 60 dias aplicado' : ''})` : ''),
      adminEmail: admin.email,
      details: { orgId: id, orgName: org.name, oldPlan, newPlan: plan, ...(plan === 'pro' ? { cycle, bonusCycles } : {}) },
    })

    return NextResponse.json({ success: true, plan })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED' || (error as Error).message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 403 })
    }
    logServerError('[PUT /api/admin/organizations/[id]/plan]', error, undefined, organizationId); console.error('[PUT /api/admin/organizations/[id]/plan]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
