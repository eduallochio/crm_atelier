import { NextResponse } from 'next/server'
import { requireAuth, assertPermission } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { orgOrderSettings } from '@/lib/db/schema'
import { eq } from 'drizzle-orm'
import { logServerError } from '@/lib/log-error'
import { isFreePlanForFeatureGate } from '@/lib/plan-limits'

const DEFAULTS = {
  order_prefix:          'OS',
  order_start_number:    1,
  order_number_format:   'sequential' as const,
  default_status:        'pendente',
  require_client:        true,
  require_service:       true,
  require_delivery_date: true,
  require_payment_method: false,
  default_delivery_days: 7,
  printer_width:         '80mm',
  auto_generate_pdf:     true,
  show_logo_on_print:    false,
  usa_horario_retirada:  false,
  usa_taxa_urgencia:     false,
  usa_contrato_formal:   false,
  clausula_contrato_texto: null as string | null,
}

function mapRow(row: {
  id: string
  organizationId: string
  orderPrefix: string | null
  orderStartNumber: number
  orderNumberFormat: string
  defaultStatus: string
  requireClient: boolean
  requireService: boolean
  requireDeliveryDate: boolean
  requirePaymentMethod: boolean
  defaultDeliveryDays: number
  printerWidth: string
  autoGeneratePdf: boolean
  showLogoOnPrint: boolean
  usaHorarioRetirada: boolean
  usaTaxaUrgencia: boolean
  usaContratoFormal: boolean
  clausulaContratoTexto: string | null
  updatedAt: Date | null
}) {
  return {
    id:                     row.id,
    organization_id:        row.organizationId,
    order_prefix:           row.orderPrefix ?? 'OS',
    order_start_number:     row.orderStartNumber,
    order_number_format:    row.orderNumberFormat,
    default_status:         row.defaultStatus,
    require_client:         row.requireClient,
    require_service:        row.requireService,
    require_delivery_date:  row.requireDeliveryDate,
    require_payment_method: row.requirePaymentMethod,
    default_delivery_days:  row.defaultDeliveryDays,
    printer_width:          row.printerWidth ?? '80mm',
    auto_generate_pdf:      row.autoGeneratePdf ?? true,
    show_logo_on_print:     row.showLogoOnPrint ?? false,
    usa_horario_retirada:   row.usaHorarioRetirada ?? false,
    usa_taxa_urgencia:      row.usaTaxaUrgencia ?? false,
    usa_contrato_formal:    row.usaContratoFormal ?? false,
    clausula_contrato_texto: row.clausulaContratoTexto ?? null,
    updated_at:             row.updatedAt,
  }
}

export async function GET() {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    organizationId = user.organizationId
    // Leitura também é permitida com a permissão de OS (não só "configuracoes")
    // — o formulário de nova OS precisa saber se horário de retirada/taxa de
    // urgência estão ligados, mesmo para quem não administra Configurações.
    // Escrita (PUT abaixo) continua exigindo "configuracoes".
    if (!user.isOwner && !user.isMaster && user.permissions.configuracoes !== true && user.permissions.ordens_servico !== true) {
      throw new Error('FORBIDDEN')
    }

    const result = await db
      .select()
      .from(orgOrderSettings)
      .where(eq(orgOrderSettings.organizationId, user.organizationId))
      .limit(1)

    if (result.length === 0) {
      return NextResponse.json({
        id: '',
        organization_id: user.organizationId,
        ...DEFAULTS,
        updated_at: new Date().toISOString(),
      })
    }

    return NextResponse.json(mapRow(result[0]))
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED') {
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    }
    if ((error as Error).message === 'FORBIDDEN')
      return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })
    logServerError('[GET /api/settings/orders]', error, undefined, organizationId); console.error('[GET /api/settings/orders]', error)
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

    // Ignora silenciosamente tentativa de ligar via API direta quando a org é Free
    const freePlan = await isFreePlanForFeatureGate(user.organizationId)

    const values = {
      organizationId:       user.organizationId,
      orderPrefix:          body.order_prefix          ?? 'OS',
      orderStartNumber:     body.order_start_number    ?? 1,
      orderNumberFormat:    body.order_number_format   ?? 'sequential',
      defaultStatus:        body.default_status        ?? 'pendente',
      requireClient:        body.require_client        !== false,
      requireService:       body.require_service       !== false,
      requireDeliveryDate:  body.require_delivery_date !== false,
      requirePaymentMethod: !!body.require_payment_method,
      defaultDeliveryDays:  body.default_delivery_days ?? 7,
      printerWidth:         body.printer_width === '58mm' ? '58mm' : '80mm',
      autoGeneratePdf:      body.auto_generate_pdf !== false,
      showLogoOnPrint:      !!body.show_logo_on_print,
      usaHorarioRetirada:   freePlan ? false : !!body.usa_horario_retirada,
      usaTaxaUrgencia:      freePlan ? false : !!body.usa_taxa_urgencia,
      // Sem gate de plano — contrato formal é liberado em todos os planos
      usaContratoFormal:      !!body.usa_contrato_formal,
      clausulaContratoTexto: typeof body.clausula_contrato_texto === 'string' && body.clausula_contrato_texto.trim() !== ''
        ? body.clausula_contrato_texto
        : null,
    }

    await db
      .insert(orgOrderSettings)
      .values(values)
      .onConflictDoUpdate({
        target: orgOrderSettings.organizationId,
        set: {
          orderPrefix:          values.orderPrefix,
          orderStartNumber:     values.orderStartNumber,
          orderNumberFormat:    values.orderNumberFormat,
          defaultStatus:        values.defaultStatus,
          requireClient:        values.requireClient,
          requireService:       values.requireService,
          requireDeliveryDate:  values.requireDeliveryDate,
          requirePaymentMethod: values.requirePaymentMethod,
          defaultDeliveryDays:  values.defaultDeliveryDays,
          printerWidth:         values.printerWidth,
          autoGeneratePdf:      values.autoGeneratePdf,
          showLogoOnPrint:      values.showLogoOnPrint,
          usaHorarioRetirada:   values.usaHorarioRetirada,
          usaTaxaUrgencia:      values.usaTaxaUrgencia,
          usaContratoFormal:      values.usaContratoFormal,
          clausulaContratoTexto: values.clausulaContratoTexto,
          updatedAt:            new Date(),
        },
      })

    const result = await db
      .select()
      .from(orgOrderSettings)
      .where(eq(orgOrderSettings.organizationId, user.organizationId))
      .limit(1)

    return NextResponse.json(mapRow(result[0]))
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED') {
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    }
    if ((error as Error).message === 'FORBIDDEN')
      return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })
    logServerError('[PUT /api/settings/orders]', error, undefined, organizationId); console.error('[PUT /api/settings/orders]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
