import { NextResponse } from 'next/server'
import { requireMasterFast } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { organizations, profiles, usageMetrics, orgServices, plans } from '@/lib/db/schema'
import { eq, and, count } from 'drizzle-orm'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { logServerError } from '@/lib/log-error'
import { getPlanLimits, hasLifetimeLicense } from '@/lib/plan-limits'
import { getCustomerPayments } from '@/lib/asaas'
import {
  sendBoasVindas,
  sendPagamentoConfirmado,
  sendPagamentoAtrasado,
  sendLimitePlano,
  sendAssinaturaCancelada,
  sendCobrancaGerada,
} from '@/lib/email'
import { EMAIL_TEMPLATES } from '@/lib/campaigns/email-templates'

function getSupabase() {
  return createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )
}

const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? 'https://meuateliersistema.com.br'

type Org = typeof organizations.$inferSelect

// Cada template transacional reenviável checa se a organização tem os dados
// reais necessários antes de montar o email — nunca envia com valor
// inventado/zerado. Mensagem explica o motivo quando bloqueado.
const REQUIRED_CHECKS: Record<string, (org: Org) => string | null> = {
  'pagamento-confirmado': (org) => org.firstPaymentConfirmedAt === null ? 'Esta organização nunca teve um pagamento confirmado.' : null,
  'pagamento-atrasado': (org) => org.subscriptionStatus !== 'active' ? 'Esta organização não tem assinatura ativa.' : null,
  'cobranca-gerada': (org) => !org.subscriptionNextDueDate ? 'Esta organização não tem uma próxima cobrança agendada.' : null,
  'assinatura-cancelada': (org) => (org.subscriptionStatus !== 'canceled' && org.subscriptionStatus !== 'inactive') ? 'Esta organização não está com a assinatura cancelada.' : null,
}

async function sendTransacional(template: string, org: Org, to: string, nome: string): Promise<{ id: string | null }> {
  const cicloLabel = org.asaasCycle === 'YEARLY' ? 'Anual' : 'Mensal'

  switch (template) {
    case 'boas-vindas':
      return sendBoasVindas(to, nome)

    case 'pagamento-confirmado': {
      const [planRow] = await db.select({ price: plans.price, priceAnnual: plans.priceAnnual }).from(plans).where(eq(plans.slug, org.plan)).limit(1)
      const valor = org.asaasCycle === 'YEARLY' ? (planRow?.priceAnnual ?? planRow?.price ?? '0') : (planRow?.price ?? '0')
      return sendPagamentoConfirmado({
        to, ciclo: cicloLabel, forma: org.asaasBillingType === 'PIX' ? 'PIX' : 'Cartão de crédito',
        data: new Date().toLocaleDateString('pt-BR'),
        proximaRenovacao: org.subscriptionNextDueDate ? new Date(org.subscriptionNextDueDate).toLocaleDateString('pt-BR', { timeZone: 'UTC' }) : '—',
        valor: `R$ ${Number(valor).toFixed(2).replace('.', ',')}`,
      })
    }

    case 'pagamento-atrasado': {
      // Valor e vencimento vêm sempre da cobrança OVERDUE real no Asaas —
      // esse dado não é persistido em organizations (só existe no payload
      // efêmero do webhook no momento do evento original), então busca
      // direto na API pra nunca mandar o email com valor inventado
      if (!org.asaasCustomerId) throw new Error('SEM_COBRANCA_ATRASADA')
      const payments = await getCustomerPayments(org.asaasCustomerId)
      const overdue = payments.find((p) => p.status === 'OVERDUE')
      if (!overdue) throw new Error('SEM_COBRANCA_ATRASADA')
      return sendPagamentoAtrasado({
        to, ciclo: cicloLabel,
        valor: `R$ ${Number(overdue.value).toFixed(2).replace('.', ',')}`,
        vencimento: new Date(`${overdue.dueDate}T12:00:00`).toLocaleDateString('pt-BR'),
        prazo: '5 dias',
        urlPagamento: `${APP_URL}/configuracoes?tab=assinatura`,
      })
    }

    case 'limite-plano': {
      const isPro = org.plan !== 'free' || await hasLifetimeLicense(org.id)
      const limits = await getPlanLimits()
      const [metrics] = await db.select({ clientsCount: usageMetrics.clientsCount, ordersCount: usageMetrics.ordersCount }).from(usageMetrics).where(eq(usageMetrics.organizationId, org.id)).limit(1)
      const [servicesRow] = await db.select({ count: count() }).from(orgServices).where(eq(orgServices.organizationId, org.id))
      const clientesUso = Number(metrics?.clientsCount ?? 0)
      const ordensUso = Number(metrics?.ordersCount ?? 0)
      const servicosUso = Number(servicesRow?.count ?? 0)
      const clientesMax = isPro ? limits.max_clients_pro : limits.max_clients_free
      const ordensMax = isPro ? limits.max_orders_pro : limits.max_orders_free
      const servicosMax = isPro ? limits.max_services_pro : limits.max_services_free
      const pct = (uso: number, max: number) => Math.min(100, Math.round((uso / max) * 100))
      const cor = (p: number) => p >= 90 ? '#B45309' : p >= 70 ? '#C8714A' : '#4F9D69'
      const pctClientes = pct(clientesUso, clientesMax)
      const pctOrdens = pct(ordensUso, ordensMax)
      const pctServicos = pct(servicosUso, servicosMax)
      return sendLimitePlano({
        to, percentual: `${Math.max(pctClientes, pctOrdens, pctServicos)}%`,
        clientesUso: String(clientesUso), clientesMax: String(clientesMax), pctClientes: `${pctClientes}%`, corClientes: cor(pctClientes),
        ordensUso: String(ordensUso), ordensMax: String(ordensMax), pctOrdens: `${pctOrdens}%`, corOrdens: cor(pctOrdens),
        servicosUso: String(servicosUso), servicosMax: String(servicosMax), pctServicos: `${pctServicos}%`, corServicos: cor(pctServicos),
      })
    }

    case 'assinatura-cancelada':
      return sendAssinaturaCancelada({ to, ciclo: cicloLabel, fimAcesso: org.subscriptionNextDueDate ? new Date(org.subscriptionNextDueDate).toLocaleDateString('pt-BR', { timeZone: 'UTC' }) : '—' })

    case 'cobranca-gerada': {
      const [planRow] = await db.select({ price: plans.price, priceAnnual: plans.priceAnnual }).from(plans).where(eq(plans.slug, org.plan)).limit(1)
      const valor = org.asaasCycle === 'YEARLY' ? (planRow?.priceAnnual ?? planRow?.price ?? '0') : (planRow?.price ?? '0')
      return sendCobrancaGerada({
        to, ciclo: cicloLabel, forma: org.asaasBillingType === 'PIX' ? 'PIX' : 'Cartão de crédito',
        valor: `R$ ${Number(valor).toFixed(2).replace('.', ',')}`,
        vencimento: org.subscriptionNextDueDate ? new Date(org.subscriptionNextDueDate).toLocaleDateString('pt-BR', { timeZone: 'UTC' }) : '—',
      })
    }

    default:
      throw new Error(`Template "${template}" não é reenviável por esta rota`)
  }
}

// POST — reenvia manualmente um dos templates transacionais reenviáveis
// para o owner de uma organização específica. Templates de campanha
// (marketing/retenção) não passam por aqui — a tela chama
// app/api/admin/campaigns/[type]/route.ts diretamente, que já revalida o
// critério da campanha antes de enviar.
export async function POST(request: Request, { params }: { params: Promise<{ template: string }> }) {
  try {
    await requireMasterFast()
    const { template } = await params

    const info = EMAIL_TEMPLATES.find((t) => t.key === template)
    if (!info || !info.reenviavel || info.campaignType) {
      return NextResponse.json({ error: 'Este template não pode ser reenviado por aqui' }, { status: 400 })
    }

    const body = await request.json()
    const { organization_id: organizationId } = body
    if (!organizationId) {
      return NextResponse.json({ error: 'organization_id é obrigatório' }, { status: 400 })
    }

    const [org] = await db.select().from(organizations).where(eq(organizations.id, organizationId)).limit(1)
    if (!org) {
      return NextResponse.json({ error: 'Organização não encontrada' }, { status: 404 })
    }

    const blockReason = REQUIRED_CHECKS[template]?.(org)
    if (blockReason) {
      return NextResponse.json({ error: blockReason }, { status: 400 })
    }

    const [owner] = await db.select({ id: profiles.id, fullName: profiles.fullName }).from(profiles).where(and(eq(profiles.organizationId, organizationId), eq(profiles.isOwner, true))).limit(1)
    if (!owner) {
      return NextResponse.json({ error: 'Nenhuma responsável encontrada para esta organização' }, { status: 404 })
    }

    const supabase = getSupabase()
    const { data: userData, error: userError } = await supabase.auth.admin.getUserById(owner.id)
    const email = userData?.user?.email
    if (userError || !email) {
      return NextResponse.json({ error: 'Email da responsável não encontrado' }, { status: 404 })
    }

    await sendTransacional(template, org, email, owner.fullName ?? 'por aí')

    return NextResponse.json({ sent: true })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED' || (error as Error).message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 403 })
    }
    if ((error as Error).message === 'SEM_COBRANCA_ATRASADA') {
      return NextResponse.json({ error: 'Esta organização não tem nenhuma cobrança atrasada no momento.' }, { status: 400 })
    }
    logServerError('[POST /api/admin/emails/[template]/send]', error)
    return NextResponse.json({ error: 'Erro ao enviar o email' }, { status: 500 })
  }
}
