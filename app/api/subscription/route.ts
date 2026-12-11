import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { organizations, plans } from '@/lib/db/schema'
import { eq } from 'drizzle-orm'
import { getSubscription, getSubscriptionPayments } from '@/lib/asaas'
import { logServerError } from '@/lib/log-error'
import { addDays } from 'date-fns'

export async function GET() {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    organizationId = user.organizationId

    const [org] = await db
      .select({
        plan:                    organizations.plan,
        subscriptionStatus:      organizations.subscriptionStatus,
        asaasSubscriptionId:     organizations.asaasSubscriptionId,
        asaasBillingType:        organizations.asaasBillingType,
        asaasCycle:              organizations.asaasCycle,
        subscriptionNextDueDate: organizations.subscriptionNextDueDate,
        firstPaymentConfirmedAt: organizations.firstPaymentConfirmedAt,
      })
      .from(organizations)
      .where(eq(organizations.id, user.organizationId))
      .limit(1)

    // PIX não tem subscription no Asaas para consultar — usa o que já está
    // persistido na organização (mantido sincronizado pelo webhook/cron)
    if (org?.asaasBillingType === 'PIX') {
      const [planRow] = await db
        .select({ price: plans.price, priceAnnual: plans.priceAnnual })
        .from(plans).where(eq(plans.slug, org.plan)).limit(1)
      const pixCycle = org.asaasCycle === 'YEARLY' ? 'YEARLY' : 'MONTHLY'
      const pixValue = pixCycle === 'YEARLY'
        ? parseFloat(planRow?.priceAnnual ?? '0') || parseFloat(planRow?.price ?? '0') * 10
        : parseFloat(planRow?.price ?? '0')
      const inBonusWindowPix = Boolean(
        org.firstPaymentConfirmedAt &&
        pixCycle === 'MONTHLY' &&
        org.subscriptionNextDueDate &&
        new Date(`${org.subscriptionNextDueDate}T12:00:00`) < addDays(new Date(org.firstPaymentConfirmedAt), 60)
      )
      return NextResponse.json({
        plan:                      org.plan,
        status:                    org.subscriptionStatus,
        next_due_date:             org.subscriptionNextDueDate,
        cycle:                     pixCycle,
        value:                     pixValue,
        first_payment_confirmed_at: org.firstPaymentConfirmedAt,
        in_bonus_window:           inBonusWindowPix,
      })
    }

    if (!org?.asaasSubscriptionId) {
      return NextResponse.json({ plan: org?.plan ?? 'free', next_due_date: null, status: org?.subscriptionStatus ?? 'inactive' })
    }

    const [subscription, payments, planRow] = await Promise.all([
      getSubscription(org.asaasSubscriptionId),
      getSubscriptionPayments(org.asaasSubscriptionId),
      db.select({ price: plans.price, priceAnnual: plans.priceAnnual })
        .from(plans).where(eq(plans.slug, org.plan)).limit(1).then(r => r[0] ?? null),
    ])

    const cycle = subscription.cycle
    const value = cycle === 'YEARLY'
      ? parseFloat(planRow?.priceAnnual ?? '0') || parseFloat(planRow?.price ?? '0') * 10
      : parseFloat(planRow?.price ?? String(subscription.value))

    // subscription.nextDueDate do Asaas pode já apontar pro vencimento seguinte
    // ao ciclo corrente (ele avança assim que a próxima cobrança é gerada,
    // antes mesmo dela vencer) — a data real que importa pro usuário é o
    // vencimento da cobrança ainda não paga mais próxima, não o da assinatura
    const nextUnpaid = payments
      .filter(p => p.status === 'PENDING' || p.status === 'OVERDUE')
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0]

    const nextDueDate = nextUnpaid?.dueDate ?? subscription.nextDueDate

    // Dentro do bônus de 60 dias da 1ª assinatura mensal: bloqueia migração pra
    // anual até o período terminar (ver /api/subscription/upgrade)
    const inBonusWindow = Boolean(
      org.firstPaymentConfirmedAt &&
      cycle === 'MONTHLY' &&
      new Date(`${nextDueDate}T12:00:00`) < addDays(new Date(org.firstPaymentConfirmedAt), 60)
    )

    return NextResponse.json({
      plan:                      org.plan,
      status:                    org.subscriptionStatus,
      next_due_date:             nextDueDate,
      cycle,
      value,
      first_payment_confirmed_at: org.firstPaymentConfirmedAt,
      in_bonus_window:           inBonusWindow,
    })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED') {
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    }
    logServerError('[GET /api/subscription]', error, undefined, organizationId)
    return NextResponse.json({ error: 'Erro ao carregar dados da assinatura' }, { status: 500 })
  }
}
