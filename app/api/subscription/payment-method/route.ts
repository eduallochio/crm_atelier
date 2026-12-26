import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { organizations } from '@/lib/db/schema'
import { eq } from 'drizzle-orm'
import { updateSubscriptionCreditCard, updateSubscriptionBillingType } from '@/lib/asaas'
import { logServerError } from '@/lib/log-error'

// POST /api/subscription/payment-method
// Troca a forma de pagamento (BOLETO <-> CREDIT_CARD) de uma assinatura
// Pro já ativa. PIX fica de fora: nunca tem subscription real no Asaas
// (é sempre cobrança avulsa via cron), então não há o que trocar aqui.
//
// Importante (confirmado testando no sandbox do Asaas): a cobrança já
// gerada para o ciclo atual NUNCA muda de forma de pagamento sozinha —
// ela continua cobrável do jeito que nasceu até vencer/ser paga/ser
// cancelada. Só o PRÓXIMO ciclo nasce com a forma nova.
export async function POST(request: Request) {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    organizationId = user.organizationId

    const body = await request.json()
    const {
      billing_type,
      card_holder_name,
      card_number,
      card_expiry_month,
      card_expiry_year,
      card_ccv,
      card_holder_cpf,
      card_holder_phone,
      card_holder_postal_code,
      card_holder_address_number,
    } = body

    const ALLOWED = ['BOLETO', 'CREDIT_CARD']
    if (!billing_type || !ALLOWED.includes(billing_type)) {
      return NextResponse.json({ error: 'Forma de pagamento inválida' }, { status: 400 })
    }

    if (billing_type === 'CREDIT_CARD') {
      if (!card_holder_name || !card_number || !card_expiry_month || !card_expiry_year || !card_ccv) {
        return NextResponse.json({ error: 'Dados do cartão incompletos' }, { status: 400 })
      }
      if (!card_holder_cpf) {
        return NextResponse.json({ error: 'CPF do titular é obrigatório para pagamento com cartão' }, { status: 400 })
      }
    }

    const [org] = await db
      .select({
        asaasSubscriptionId: organizations.asaasSubscriptionId,
        asaasBillingType:    organizations.asaasBillingType,
        subscriptionStatus:  organizations.subscriptionStatus,
        email:               organizations.email,
        phone:               organizations.phone,
      })
      .from(organizations)
      .where(eq(organizations.id, user.organizationId))
      .limit(1)

    // asaasSubscriptionId ausente já cobre o caso PIX por si só (PIX
    // nunca tem subscription real — é sempre cobrança avulsa via cron em
    // app/api/cron/generate-pix-renewal). Reforçado por
    // asaasBillingType === 'PIX' (gravado só no checkout PIX) como
    // segunda checagem, a prova de futuro.
    if (!org?.asaasSubscriptionId || org.asaasBillingType === 'PIX') {
      return NextResponse.json({
        error: 'Nenhuma assinatura com cartão/boleto encontrada. Assinaturas PIX não suportam troca de forma de pagamento por aqui ainda.',
      }, { status: 400 })
    }

    if (org.subscriptionStatus !== 'active') {
      return NextResponse.json({ error: 'Assinatura não está ativa' }, { status: 400 })
    }

    // asaasBillingType pode legitimamente estar null numa organização
    // BOLETO real que nunca passou pelo checkout atual — a comparação só
    // bloqueia quando o valor já é explicitamente igual, nunca quando
    // está null
    if (org.asaasBillingType === billing_type) {
      return NextResponse.json({ error: 'Esta já é a forma de pagamento atual' }, { status: 400 })
    }

    // creditCardHolderInfo.email vazio pode falhar silenciosamente ou de
    // forma confusa do lado do Asaas — recusa antes de tentar, em vez de
    // deixar a chamada seguir com um e-mail em branco
    const cardEmail = org.email ?? user.email ?? ''
    if (billing_type === 'CREDIT_CARD' && !cardEmail) {
      return NextResponse.json({ error: 'Não foi possível identificar um e-mail para o titular do cartão' }, { status: 400 })
    }

    // invalid_action ("já existe uma atualização em andamento") pode vir
    // de qualquer uma das duas chamadas ao Asaas — mesma trava do lado
    // deles, não só do endpoint de cartão — então as duas passam pelo
    // mesmo tratamento em vez de só a branch de cartão ter a mensagem
    // amigável
    try {
      if (billing_type === 'CREDIT_CARD') {
        await updateSubscriptionCreditCard(org.asaasSubscriptionId, {
          creditCard: {
            holderName:  card_holder_name,
            number:      card_number.replace(/\s/g, ''),
            expiryMonth: card_expiry_month,
            expiryYear:  card_expiry_year,
            ccv:         card_ccv,
          },
          creditCardHolderInfo: {
            name:          card_holder_name,
            email:         cardEmail,
            cpfCnpj:       card_holder_cpf.replace(/\D/g, ''),
            postalCode:    card_holder_postal_code?.replace(/\D/g, ''),
            addressNumber: card_holder_address_number,
            phone:         card_holder_phone?.replace(/\D/g, '') || org.phone?.replace(/\D/g, ''),
          },
        })
      } else {
        await updateSubscriptionBillingType(org.asaasSubscriptionId, 'BOLETO')
      }
    } catch (asaasError) {
      const msg = (asaasError as Error).message ?? ''
      if (msg.includes('invalid_action')) {
        return NextResponse.json({
          error: 'Já existe uma troca de forma de pagamento em andamento para esta assinatura. Aguarde alguns minutos e tente novamente.',
        }, { status: 409 })
      }
      throw asaasError
    }

    // Mantém organizations.asaasBillingType alinhado com a subscription
    // real — mesmo campo que app/api/subscription/cancel/route.ts e o
    // cron de PIX usam pra decidir comportamento
    await db
      .update(organizations)
      .set({ asaasBillingType: billing_type, updatedAt: new Date() })
      .where(eq(organizations.id, user.organizationId))

    return NextResponse.json({ success: true, billing_type })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED') {
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    }
    logServerError('[POST /api/subscription/payment-method]', error, undefined, organizationId)
    const msg = (error as Error).message ?? ''
    const friendly = msg.includes('Asaas')
      ? `Erro no gateway: ${msg.split('→')[1]?.trim() ?? msg}`
      : 'Erro ao trocar a forma de pagamento'
    return NextResponse.json({ error: friendly }, { status: 500 })
  }
}
