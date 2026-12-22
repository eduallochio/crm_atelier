import { z } from 'zod'

export const organizationSettingsSchema = z.object({
  name: z.string().min(1, 'Nome é obrigatório'),
  email: z.string().email('Email inválido').optional().or(z.literal('')),
  phone: z.string().optional(),
  cnpj: z.string().optional(),
  address: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  zip_code: z.string().optional(),
  website: z.string().url('URL inválida').optional().or(z.literal('')),
  logo_url: z.string().optional(),
  instagram: z.string().optional(),
  facebook: z.string().optional(),
  twitter: z.string().optional(),
  tiktok: z.string().optional(),
  kwai: z.string().optional(),
})

export const customizationSettingsSchema = z.object({
  primary_color: z.string().regex(/^#[0-9A-F]{6}$/i, 'Cor inválida'),
  secondary_color: z.string().regex(/^#[0-9A-F]{6}$/i, 'Cor inválida'),
  logo_url: z.string().optional(),
  atelier_name: z.string().optional(),
})

export const financialSettingsSchema = z.object({
  payment_methods: z.object({
    dinheiro: z.boolean(),
    pix: z.boolean(),
    credito: z.boolean(),
    debito: z.boolean(),
    outros: z.boolean(),
  }),
  late_fee_percentage: z.number().min(0).max(100).optional(),
  interest_rate_per_month: z.number().min(0).max(100).optional(),
  cashier_requires_opening: z.boolean(),
  cashier_opening_balance_required: z.boolean(),
  expense_categories: z.array(z.string()).optional(),
  income_categories: z.array(z.string()).optional(),
  pix_key: z.string().optional(),
  show_pix_key_on_order: z.boolean().optional(),
  billing_cycle_start_day: z.number().int().min(1).max(28).optional(),
  valor_hora_padrao: z.number().min(0).optional().nullable(),
  pricing_modo_padrao: z.enum(['markup_sobre_venda', 'multiplicador', 'manual']).optional().nullable(),
  pricing_margem_padrao: z.number().min(0).max(99).optional().nullable(),
  pricing_multiplicador_padrao: z.number().min(0).optional().nullable(),
  custo_fixo_mensal: z.number().min(0).optional().nullable(),
  servicos_esperados_mes: z.number().int().min(0).optional().nullable(),
})

export const notificationSettingsSchema = z.object({
  notify_client_birthday: z.boolean(),
  notify_order_ready: z.boolean(),
  notify_payment_reminder: z.boolean(),
  notify_order_delayed: z.boolean(),
  notify_low_stock: z.boolean(),
  notify_new_client: z.boolean(),
  email_notifications_enabled: z.boolean(),
  notification_email: z.string().email('Email inválido').optional().or(z.literal('')),
  birthday_reminder_days: z.number().int().min(0).max(30),
  payment_reminder_days: z.number().int().min(0).max(30),
  order_reminder_days: z.number().int().min(0).max(30),
  ordem_aviso_ativo: z.boolean(),
  ordem_aviso_texto: z.string().max(1000, 'Máximo de 1000 caracteres').optional().or(z.literal('')),
  ordem_pronta_texto: z.string().max(1000, 'Máximo de 1000 caracteres').optional().or(z.literal('')),
})

export const orderSettingsSchema = z.object({
  order_prefix: z.string().optional(),
  order_start_number: z.number().int().min(1),
  order_number_format: z.enum(['sequential', 'yearly', 'monthly']),
  custom_statuses: z.array(z.string()).optional(),
  default_status: z.string(),
  require_client: z.boolean(),
  require_service: z.boolean(),
  require_delivery_date: z.boolean(),
  require_payment_method: z.boolean(),
  default_delivery_days: z.number().int().min(1).max(365),
  printer_width: z.enum(['58mm', '80mm']).default('80mm'),
  auto_generate_pdf: z.boolean().default(true),
  show_logo_on_print: z.boolean().default(false),
  usa_horario_retirada: z.boolean().default(false),
  usa_taxa_urgencia: z.boolean().default(false),
  usa_contrato_formal: z.boolean().default(false),
  clausula_contrato_texto: z.string().max(2000, 'Máximo de 2000 caracteres').optional().or(z.literal('')).nullable(),
})

export const systemPreferencesSchema = z.object({
  date_format: z.enum(['dd/MM/yyyy', 'MM/dd/yyyy', 'yyyy-MM-dd']),
  time_format: z.enum(['12h', '24h']),
  currency: z.enum(['BRL', 'USD', 'EUR']),
  timezone: z.string(),
  language: z.enum(['pt-BR', 'en-US', 'es-ES']),
  theme: z.enum(['light', 'dark', 'auto']),
  compact_mode: z.boolean(),
  show_tooltips: z.boolean(),
  controla_estoque: z.boolean(),
  fechamento_automatico_caixa: z.boolean(),
  usa_embalagem: z.boolean(),
  embalagem_soma_total: z.boolean(),
  embalagem_destacar_recibo: z.boolean(),
})

export type OrganizationSettingsInput = z.infer<typeof organizationSettingsSchema>
export type CustomizationSettingsInput = z.infer<typeof customizationSettingsSchema>
export type FinancialSettingsInput = z.infer<typeof financialSettingsSchema>
export type NotificationSettingsInput = z.infer<typeof notificationSettingsSchema>
export type OrderSettingsInput = z.infer<typeof orderSettingsSchema>
export type SystemPreferencesInput = z.infer<typeof systemPreferencesSchema>
