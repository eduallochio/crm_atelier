import { NextResponse } from 'next/server'
import { requireAuth, assertPermission } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { orgFinancialSettings } from '@/lib/db/schema'
import { eq } from 'drizzle-orm'
import { logServerError } from '@/lib/log-error'

const DEFAULTS = {
  payment_methods: { dinheiro: true, pix: true, credito: true, debito: true, outros: true },
  cashier_requires_opening: true,
  cashier_opening_balance_required: false,
  expense_categories: [] as string[],
  income_categories: [] as string[],
  billing_cycle_start_day: 1,
  valor_hora_padrao: null as number | null,
  pricing_modo_padrao: null as string | null,
  pricing_margem_padrao: null as number | null,
  pricing_multiplicador_padrao: null as number | null,
  custo_fixo_mensal: null as number | null,
  servicos_esperados_mes: null as number | null,
}

export async function GET() {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    // Leitura também é permitida com a permissão de OS (não só "configuracoes")
    // — a chave Pix e a preferência de exibi-la são usadas no recibo da
    // ordem, mesmo para quem não administra Configurações.
    // Escrita (PUT abaixo) continua exigindo "configuracoes".
    if (!user.isOwner && !user.isMaster && user.permissions.configuracoes !== true && user.permissions.ordens_servico !== true) {
      throw new Error('FORBIDDEN')
    }
    organizationId = user.organizationId

    const result = await db
      .select()
      .from(orgFinancialSettings)
      .where(eq(orgFinancialSettings.organizationId, user.organizationId))
      .limit(1)

    if (result.length === 0) {
      return NextResponse.json({
        id: '',
        organization_id: user.organizationId,
        ...DEFAULTS,
        updated_at: new Date().toISOString(),
      })
    }

    const row = result[0]
    return NextResponse.json({
      ...row,
      payment_methods:         row.paymentMethodsJson       ?? DEFAULTS.payment_methods,
      expense_categories:      row.expenseCategoriesJson    ?? [],
      income_categories:       row.incomeCategoriesJson     ?? [],
      pix_key:                 row.pixKey                   ?? null,
      show_pix_key_on_order:   row.showPixKeyOnOrder        ?? false,
      autoLaunchSubscription:  row.autoLaunchSubscription   ?? false,
      billing_cycle_start_day: row.billingCycleStartDay     ?? DEFAULTS.billing_cycle_start_day,
      valor_hora_padrao:            row.valorHoraPadrao            != null ? Number(row.valorHoraPadrao) : null,
      pricing_modo_padrao:          row.pricingModoPadrao          ?? null,
      pricing_margem_padrao:        row.pricingMargemPadrao        != null ? Number(row.pricingMargemPadrao) : null,
      pricing_multiplicador_padrao: row.pricingMultiplicadorPadrao != null ? Number(row.pricingMultiplicadorPadrao) : null,
      custo_fixo_mensal:            row.custoFixoMensal            != null ? Number(row.custoFixoMensal) : null,
      servicos_esperados_mes:       row.servicosEsperadosMes       ?? null,
    })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED')
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    if ((error as Error).message === 'FORBIDDEN')
      return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })
    logServerError('[GET /api/settings/financial]', error, undefined, organizationId); console.error('[GET /api/settings/financial]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}

// POST — atualiza campos pontuais sem sobrescrever tudo (usado pelo toggle de lançamento automático)
export async function POST(request: Request) {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    assertPermission(user, 'configuracoes')
    organizationId = user.organizationId
    const body = await request.json()

    const patch: Partial<typeof orgFinancialSettings.$inferInsert> = {
      organizationId: user.organizationId,
    }
    if (typeof body.autoLaunchSubscription === 'boolean') {
      patch.autoLaunchSubscription = body.autoLaunchSubscription
    }

    const { organizationId: _omit, ...patchWithoutOrgId } = patch
    await db
      .insert(orgFinancialSettings)
      .values({ ...patch, organizationId: user.organizationId, paymentMethodsJson: DEFAULTS.payment_methods })
      .onConflictDoUpdate({
        target: orgFinancialSettings.organizationId,
        set: { ...patchWithoutOrgId, updatedAt: new Date() },
      })

    return NextResponse.json({ ok: true })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED')
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    if ((error as Error).message === 'FORBIDDEN')
      return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })
    logServerError('[POST /api/settings/financial]', error, undefined, organizationId)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}

export async function PUT(request: Request) {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    assertPermission(user, 'configuracoes')
    organizationId = user.organizationId
    const body = await request.json()

    // 1-28 só: dias 29-31 não existem em todos os meses, e permitir isso
    // criaria ambiguidade de "qual dia vira o ciclo em fevereiro" — já
    // bloqueado também por CHECK constraint no banco como segunda camada.
    if (body.billing_cycle_start_day !== undefined) {
      const day = Number(body.billing_cycle_start_day)
      if (!Number.isInteger(day) || day < 1 || day > 28) {
        return NextResponse.json({ error: 'Dia de início do ciclo deve ser entre 1 e 28' }, { status: 400 })
      }
    }

    // Margem percentual da calculadora de precificação — mesma faixa
    // validada no Zod (lib/validations/settings.ts), reforçada aqui
    if (body.pricing_margem_padrao !== undefined && body.pricing_margem_padrao !== null) {
      const margem = Number(body.pricing_margem_padrao)
      if (isNaN(margem) || margem < 0 || margem > 99) {
        return NextResponse.json({ error: 'Margem de precificação deve ser entre 0 e 99' }, { status: 400 })
      }
    }

    const values = {
      organizationId:              user.organizationId,
      paymentMethodsJson:          body.payment_methods      ?? DEFAULTS.payment_methods,
      lateFeePercentage:           body.late_fee_percentage  ?? null,
      interestRatePerMonth:        body.interest_rate_per_month ?? null,
      cashierRequiresOpening:      body.cashier_requires_opening !== false,
      cashierOpeningBalanceRequired: !!body.cashier_opening_balance_required,
      expenseCategoriesJson:       body.expense_categories   ?? [],
      incomeCategoriesJson:        body.income_categories    ?? [],
      pixKey:                      body.pix_key              ?? null,
      showPixKeyOnOrder:           !!body.show_pix_key_on_order,
      billingCycleStartDay:        body.billing_cycle_start_day ?? DEFAULTS.billing_cycle_start_day,
      valorHoraPadrao:             body.valor_hora_padrao             ?? null,
      pricingModoPadrao:           body.pricing_modo_padrao           ?? null,
      pricingMargemPadrao:         body.pricing_margem_padrao         ?? null,
      pricingMultiplicadorPadrao:  body.pricing_multiplicador_padrao  ?? null,
      custoFixoMensal:             body.custo_fixo_mensal             ?? null,
      servicosEsperadosMes:        body.servicos_esperados_mes        ?? null,
    }

    await db
      .insert(orgFinancialSettings)
      .values(values)
      .onConflictDoUpdate({
        target: orgFinancialSettings.organizationId,
        set: {
          paymentMethodsJson:          values.paymentMethodsJson,
          lateFeePercentage:           values.lateFeePercentage,
          interestRatePerMonth:        values.interestRatePerMonth,
          cashierRequiresOpening:      values.cashierRequiresOpening,
          cashierOpeningBalanceRequired: values.cashierOpeningBalanceRequired,
          expenseCategoriesJson:       values.expenseCategoriesJson,
          incomeCategoriesJson:        values.incomeCategoriesJson,
          pixKey:                      values.pixKey,
          showPixKeyOnOrder:           values.showPixKeyOnOrder,
          billingCycleStartDay:        values.billingCycleStartDay,
          valorHoraPadrao:             values.valorHoraPadrao,
          pricingModoPadrao:           values.pricingModoPadrao,
          pricingMargemPadrao:         values.pricingMargemPadrao,
          pricingMultiplicadorPadrao:  values.pricingMultiplicadorPadrao,
          custoFixoMensal:             values.custoFixoMensal,
          servicosEsperadosMes:        values.servicosEsperadosMes,
          updatedAt:                   new Date(),
        },
      })

    const result = await db
      .select()
      .from(orgFinancialSettings)
      .where(eq(orgFinancialSettings.organizationId, user.organizationId))
      .limit(1)

    const row = result[0]
    return NextResponse.json({
      ...row,
      payment_methods:         row.paymentMethodsJson    ?? DEFAULTS.payment_methods,
      expense_categories:      row.expenseCategoriesJson ?? [],
      income_categories:       row.incomeCategoriesJson  ?? [],
      pix_key:                 row.pixKey               ?? null,
      show_pix_key_on_order:   row.showPixKeyOnOrder     ?? false,
      billing_cycle_start_day: row.billingCycleStartDay  ?? DEFAULTS.billing_cycle_start_day,
      valor_hora_padrao:            row.valorHoraPadrao            != null ? Number(row.valorHoraPadrao) : null,
      pricing_modo_padrao:          row.pricingModoPadrao          ?? null,
      pricing_margem_padrao:        row.pricingMargemPadrao        != null ? Number(row.pricingMargemPadrao) : null,
      pricing_multiplicador_padrao: row.pricingMultiplicadorPadrao != null ? Number(row.pricingMultiplicadorPadrao) : null,
      custo_fixo_mensal:            row.custoFixoMensal            != null ? Number(row.custoFixoMensal) : null,
      servicos_esperados_mes:       row.servicosEsperadosMes       ?? null,
    })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED')
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    if ((error as Error).message === 'FORBIDDEN')
      return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })
    logServerError('[PUT /api/settings/financial]', error, undefined, organizationId); console.error('[PUT /api/settings/financial]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
