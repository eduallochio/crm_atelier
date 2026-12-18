import { NextResponse } from 'next/server'
import { requireMasterFast } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { manualPayments, organizations } from '@/lib/db/schema'
import { eq, desc } from 'drizzle-orm'
import { logServerError } from '@/lib/log-error'

// GET /api/admin/manual-payments
// Lista pagamentos recebidos fora do Asaas (ex: Pix direto + comprovante por
// WhatsApp, registrados no upgrade manual em
// app/api/admin/organizations/[id]/plan/route.ts). Formato compatível com
// Invoice (app/admin/billing/page.tsx) pra concatenar com as faturas reais
// do Asaas numa única lista/métrica — source: 'manual' diferencia as duas
// origens na UI (InvoicesTable).
export async function GET() {
  try {
    await requireMasterFast()

    const rows = await db
      .select({
        id:             manualPayments.id,
        organizationId: manualPayments.organizationId,
        organizationName: organizations.name,
        plan:           manualPayments.plan,
        amount:         manualPayments.amount,
        paymentMethod:  manualPayments.paymentMethod,
        notes:          manualPayments.notes,
        createdAt:      manualPayments.createdAt,
      })
      .from(manualPayments)
      .innerJoin(organizations, eq(organizations.id, manualPayments.organizationId))
      .orderBy(desc(manualPayments.createdAt))

    const invoices = rows.map((r) => {
      const amount = Number(r.amount)
      const createdAtStr = r.createdAt ? new Date(r.createdAt).toISOString() : new Date().toISOString()
      return {
        id:               r.id,
        organizationId:   r.organizationId,
        organizationName: r.organizationName,
        plan:             r.plan,
        amount,
        netAmount:        amount, // sem taxa de gateway — valor líquido = bruto
        status:           'paid' as const,
        dueDate:          createdAtStr,
        paidDate:         createdAtStr,
        invoiceUrl:       null,
        source:           'manual' as const,
        paymentMethod:    r.paymentMethod,
        notes:            r.notes,
      }
    })

    return NextResponse.json(invoices)
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED' || (error as Error).message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    logServerError('[GET /api/admin/manual-payments]', error); console.error('[GET /api/admin/manual-payments]', error)
    return NextResponse.json({ error: 'Erro ao carregar pagamentos manuais' }, { status: 500 })
  }
}
