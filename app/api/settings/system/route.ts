import { NextResponse } from 'next/server'
import { requireAuth, assertPermission } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { orgSystemPreferences } from '@/lib/db/schema'
import { eq } from 'drizzle-orm'
import { logServerError } from '@/lib/log-error'
import { isFreePlanForFeatureGate } from '@/lib/plan-limits'

const DEFAULTS = {
  dateFormat:   'dd/MM/yyyy',
  timeFormat:   '24h',
  currency:     'BRL',
  timezone:     'America/Sao_Paulo',
  language:     'pt-BR',
  theme:        'light',
  compactMode:  false,
  showTooltips: true,
}

export async function GET() {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    organizationId = user.organizationId
    // Leitura também é permitida com a permissão de OS (não só "configuracoes")
    // — o formulário de nova OS precisa saber se Embalagem/Taxa de Urgência
    // estão ligadas, mesmo para quem não administra Configurações.
    // Escrita (PUT abaixo) continua exigindo "configuracoes".
    if (!user.isOwner && !user.isMaster && user.permissions.configuracoes !== true && user.permissions.ordens_servico !== true) {
      throw new Error('FORBIDDEN')
    }

    const result = await db
      .select()
      .from(orgSystemPreferences)
      .where(eq(orgSystemPreferences.organizationId, user.organizationId))
      .limit(1)

    if (result.length === 0) {
      // Cria o registro com defaults para que o id seja sempre um UUID válido
      await db.insert(orgSystemPreferences).values({
        organizationId:            user.organizationId,
        dateFormat:                DEFAULTS.dateFormat,
        timeFormat:                DEFAULTS.timeFormat,
        currency:                  DEFAULTS.currency,
        timezone:                  DEFAULTS.timezone,
        language:                  DEFAULTS.language,
        theme:                     DEFAULTS.theme,
        compactMode:               DEFAULTS.compactMode,
        showTooltips:              DEFAULTS.showTooltips,
        controlaEstoque:           false,
        fechamentoAutomaticoCaixa: true,
        usaEmbalagem:              false,
        embalagemSomaTotal:        false,
        embalagemDestacarRecibo:   false,
      }).onConflictDoNothing()

      const created = await db
        .select()
        .from(orgSystemPreferences)
        .where(eq(orgSystemPreferences.organizationId, user.organizationId))
        .limit(1)

      result.push(created[0])
    }

    const r = result[0]
    return NextResponse.json({
      id:                          r.id,
      organization_id:             r.organizationId,
      date_format:                 r.dateFormat,
      time_format:                 r.timeFormat,
      currency:                    r.currency,
      timezone:                    r.timezone,
      language:                    r.language,
      theme:                       r.theme,
      compact_mode:                r.compactMode,
      show_tooltips:               r.showTooltips,
      controla_estoque:            r.controlaEstoque,
      fechamento_automatico_caixa: r.fechamentoAutomaticoCaixa,
      usa_embalagem:               r.usaEmbalagem,
      embalagem_soma_total:        r.embalagemSomaTotal,
      embalagem_destacar_recibo:   r.embalagemDestacarRecibo,
      updated_at:                  r.updatedAt,
    })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED') {
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    }
    if ((error as Error).message === 'FORBIDDEN')
      return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })
    logServerError('[GET /api/settings/system]', error, undefined, organizationId)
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

    // Embalagem (e Horário de Retirada/Taxa de Urgência, em /api/settings/orders)
    // é exclusiva Pro/Enterprise — ignora silenciosamente tentativa de ligar
    // via API direta quando a org é Free, mesmo que o valor enviado seja true
    const freePlan = await isFreePlanForFeatureGate(user.organizationId)

    const values = {
      organizationId:            user.organizationId,
      dateFormat:                body.date_format ?? 'dd/MM/yyyy',
      timeFormat:                body.time_format ?? '24h',
      currency:                  body.currency    ?? 'BRL',
      timezone:                  body.timezone    ?? 'America/Sao_Paulo',
      language:                  body.language    ?? 'pt-BR',
      theme:                     body.theme       ?? 'light',
      compactMode:               !!body.compact_mode,
      showTooltips:              body.show_tooltips !== false,
      controlaEstoque:           !!body.controla_estoque,
      fechamentoAutomaticoCaixa: body.fechamento_automatico_caixa !== false,
      usaEmbalagem:              freePlan ? false : !!body.usa_embalagem,
      embalagemSomaTotal:        freePlan ? false : !!body.embalagem_soma_total,
      embalagemDestacarRecibo:   freePlan ? false : !!body.embalagem_destacar_recibo,
    }

    await db
      .insert(orgSystemPreferences)
      .values(values)
      .onConflictDoUpdate({
        target: orgSystemPreferences.organizationId,
        set: {
          dateFormat:                values.dateFormat,
          timeFormat:                values.timeFormat,
          currency:                  values.currency,
          timezone:                  values.timezone,
          language:                  values.language,
          theme:                     values.theme,
          compactMode:               values.compactMode,
          showTooltips:              values.showTooltips,
          controlaEstoque:           values.controlaEstoque,
          fechamentoAutomaticoCaixa: values.fechamentoAutomaticoCaixa,
          usaEmbalagem:              values.usaEmbalagem,
          embalagemSomaTotal:        values.embalagemSomaTotal,
          embalagemDestacarRecibo:   values.embalagemDestacarRecibo,
          updatedAt:                 new Date(),
        },
      })

    const result = await db
      .select()
      .from(orgSystemPreferences)
      .where(eq(orgSystemPreferences.organizationId, user.organizationId))
      .limit(1)

    const r = result[0]
    return NextResponse.json({
      id:                          r.id,
      organization_id:             r.organizationId,
      date_format:                 r.dateFormat,
      time_format:                 r.timeFormat,
      currency:                    r.currency,
      timezone:                    r.timezone,
      language:                    r.language,
      theme:                       r.theme,
      compact_mode:                r.compactMode,
      show_tooltips:               r.showTooltips,
      controla_estoque:            r.controlaEstoque,
      fechamento_automatico_caixa: r.fechamentoAutomaticoCaixa,
      usa_embalagem:               r.usaEmbalagem,
      embalagem_soma_total:        r.embalagemSomaTotal,
      embalagem_destacar_recibo:   r.embalagemDestacarRecibo,
      updated_at:                  r.updatedAt,
    })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED') {
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    }
    if ((error as Error).message === 'FORBIDDEN')
      return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })
    logServerError('[PUT /api/settings/system]', error, undefined, organizationId)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
