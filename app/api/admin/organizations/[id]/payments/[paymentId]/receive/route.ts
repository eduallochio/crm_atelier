import { NextResponse } from 'next/server'
import { requireMasterFast } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { organizations } from '@/lib/db/schema'
import { eq } from 'drizzle-orm'
import { getPayment, receivePaymentInCash } from '@/lib/asaas'
import { logAdminAction } from '@/lib/admin-log'
import { logServerError } from '@/lib/log-error'
import { format } from 'date-fns'

// POST — dá baixa manual numa cobrança pendente/vencida de uma assinatura
// real no Asaas (ex: cliente pagou via Pix direto pro CNPJ + comprovante
// por WhatsApp, em vez de pagar o boleto/cartão gerado). Usa
// receiveInCash no Asaas, que dispara o webhook PAYMENT_RECEIVED — o
// próprio webhook (app/api/webhooks/asaas/route.ts) já ativa o plano,
// avança o ciclo e aplica bônus se for o caso. Esta rota não escreve em
// organizations diretamente, pra não duplicar essa lógica por dois
// caminhos que podem divergir.
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; paymentId: string }> }
) {
  let organizationId: string | undefined
  try {
    const admin = await requireMasterFast()
    const { id, paymentId } = await params
    organizationId = id

    const body = await request.json().catch(() => ({}))
    const { payment_date, notes, value: rawValue } = body

    const [org] = await db
      .select({ name: organizations.name, asaasSubscriptionId: organizations.asaasSubscriptionId })
      .from(organizations)
      .where(eq(organizations.id, id))
      .limit(1)

    if (!org?.asaasSubscriptionId) {
      return NextResponse.json({ error: 'Organização não possui assinatura ativa no Asaas' }, { status: 404 })
    }

    let payment
    try {
      payment = await getPayment(paymentId)
    } catch (asaasError) {
      if ((asaasError as Error).message.includes('→ 404')) {
        return NextResponse.json({ error: 'Cobrança não encontrada no Asaas' }, { status: 404 })
      }
      throw asaasError
    }

    // Nunca confiar só no paymentId vindo do client sem checar que ele
    // pertence à assinatura desta organização — mesmo princípio de
    // corroboração já usado no webhook (nunca agir sobre um recurso do
    // Asaas sem confirmar a quem ele pertence antes)
    if (payment.subscription !== org.asaasSubscriptionId) {
      return NextResponse.json({ error: 'Esta cobrança não pertence a esta organização' }, { status: 403 })
    }

    if (!['PENDING', 'OVERDUE'].includes(payment.status)) {
      return NextResponse.json({ error: 'Esta cobrança já não está pendente' }, { status: 400 })
    }

    // value vem do body, mas sempre com fallback no valor real da
    // cobrança — permite desconto negociado à parte. Diferente do
    // "hasExplicitAmount" em .../plan/route.ts (onde 0 é uma cortesia
    // válida num upgrade manual do zero), aqui é a confirmação de que uma
    // cobrança real foi paga — 0 nunca é um pagamento de verdade, então é
    // rejeitado explicitamente, não tratado como "valor ausente"
    if (typeof rawValue === 'number' && rawValue <= 0) {
      return NextResponse.json({ error: 'O valor recebido precisa ser maior que zero' }, { status: 400 })
    }
    // Limite superior pra pegar erro de digitação (ex: dígito a mais) antes
    // de registrar um valor errado em produção — desconto é sempre
    // permitido (sem limite inferior além de > 0), só o lado "maior que a
    // cobrança" é suspeito o bastante pra travar e pedir confirmação por
    // outro caminho (ajustar o valor da cobrança direto no Asaas, se for
    // intencional)
    if (typeof rawValue === 'number' && rawValue > payment.value * 2) {
      return NextResponse.json({
        error: `Valor muito acima da cobrança original (R$ ${payment.value.toFixed(2)}). Confira se não houve erro de digitação.`,
      }, { status: 400 })
    }
    const hasExplicitValue = typeof rawValue === 'number' && rawValue > 0
    const receivedValue = hasExplicitValue ? rawValue : payment.value

    const paymentDate = typeof payment_date === 'string' && payment_date
      ? payment_date
      : format(new Date(), 'yyyy-MM-dd')

    await receivePaymentInCash(paymentId, {
      paymentDate,
      value: receivedValue,
      notifyCustomer: false,
    })

    await logAdminAction({
      action: 'MANUAL_PAYMENT_RECEIVED',
      resourceType: 'organization',
      resourceId: id,
      description: `Cobrança ${paymentId} (R$ ${receivedValue.toFixed(2)}) de "${org.name}" marcada como recebida manualmente`,
      adminEmail: admin.email,
      details: { orgId: id, paymentId, value: receivedValue, paymentDate, notes: typeof notes === 'string' ? notes.trim() || null : null },
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED' || (error as Error).message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 403 })
    }
    logServerError('[POST /api/admin/organizations/[id]/payments/[paymentId]/receive]', error, undefined, organizationId)
    return NextResponse.json({ error: 'Erro ao dar baixa na cobrança' }, { status: 500 })
  }
}
