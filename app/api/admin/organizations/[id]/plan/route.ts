import { NextRequest, NextResponse } from 'next/server'
import { requireMasterFast } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { organizations, plans, manualPayments } from '@/lib/db/schema'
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
    // cycle/payment_method/amount/notes só são usados no upgrade manual pra
    // pro (ex: cliente pagou via Pix direto, comprovante confirmado por
    // WhatsApp — ver admin_error_logs, chave Pix da conta Asaas instável).
    // cycle é opcional, default MONTHLY, pra não quebrar nenhuma chamada
    // existente que só manda { plan }
    const { plan, cycle: rawCycle, payment_method, amount: rawAmount, notes } = await request.json()
    const cycle: 'MONTHLY' | 'YEARLY' = rawCycle === 'YEARLY' ? 'YEARLY' : 'MONTHLY'

    const validPlans = ['free', 'pro']
    if (!plan || !validPlans.includes(plan)) {
      return NextResponse.json({ error: 'Plano inválido' }, { status: 400 })
    }
    // Upgrade manual pra Pro precisa saber como o pagamento foi recebido —
    // é o que torna esse valor rastreável no financeiro (manual_payments),
    // diferente do fluxo automático via Asaas que já sabe a forma pelo
    // próprio webhook
    if (plan === 'pro' && (typeof payment_method !== 'string' || !payment_method.trim())) {
      return NextResponse.json({ error: 'Informe a forma de pagamento' }, { status: 400 })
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
    let amount = 0

    if (plan === 'pro') {
      // amount vem do frontend (pode refletir desconto negociado à parte),
      // mas sempre com um fallback seguro no preço real do plano — nunca
      // confia cegamente num valor arbitrário vindo do client
      const [planRow] = await db
        .select({ price: plans.price, priceAnnual: plans.priceAnnual })
        .from(plans)
        .where(eq(plans.slug, 'pro'))
        .limit(1)
      const defaultPrice = cycle === 'YEARLY'
        ? Number(planRow?.priceAnnual ?? planRow?.price ?? 0)
        : Number(planRow?.price ?? 0)
      // >= 0 (não > 0): 0 é um valor válido — ex: cortesia/desconto total
      // que o admin registra intencionalmente, não deve ser descartado como
      // "ausente" e substituído pelo preço cheio
      const hasExplicitAmount = typeof rawAmount === 'number' && rawAmount >= 0
      if (!hasExplicitAmount && !planRow) {
        // Nem o frontend mandou um valor nem a tabela plans tem o plano pro
        // cadastrado — gravar R$0 silenciosamente mascararia um problema de
        // configuração real, melhor recusar e pedir pra informar manualmente
        return NextResponse.json({ error: 'Informe o valor — não foi possível calcular o preço do plano automaticamente' }, { status: 400 })
      }
      amount = hasExplicitAmount ? rawAmount : defaultPrice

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
    } else {
      // Downgrade pra Free — limpa os campos de assinatura (status, forma de
      // pagamento, ciclo, data de renovação). Sem isso, uma org que passou
      // pelo upgrade manual (ou teve assinatura real cancelada antes de
      // chegar aqui) ficava com plan: 'free' mas subscriptionStatus: 'active'
      // sobrando, inflando a contagem de "Orgs Ativas" em /admin/billing.
      // Não mexe em asaasSubscriptionId — cancelamento de assinatura real no
      // Asaas é tratado por PUT /api/admin/organizations/[id]/state.
      updateFields.subscriptionStatus = 'inactive'
      updateFields.asaasBillingType = null
      updateFields.asaasCycle = null
      updateFields.subscriptionNextDueDate = null
    }

    await db
      .update(organizations)
      .set(updateFields)
      .where(eq(organizations.id, id))

    if (plan === 'pro') {
      await db.insert(manualPayments).values({
        organizationId: id,
        plan,
        cycle,
        amount: String(amount),
        paymentMethod: payment_method.trim(),
        notes: typeof notes === 'string' ? notes.trim() || null : null,
        adminEmail: admin.email,
      })
    }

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
