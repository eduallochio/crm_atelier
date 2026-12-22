export interface OrganizationSettings {
  id: string
  organization_id: string
  name: string
  slug: string
  email?: string
  phone?: string
  cnpj?: string
  address?: string
  city?: string
  state?: string
  zip_code?: string
  website?: string
  logo_url?: string
  instagram?: string
  facebook?: string
  twitter?: string
  tiktok?: string
  kwai?: string
  created_at: string
  updated_at: string
}

export interface CustomizationSettings {
  id: string
  organization_id: string
  primary_color: string
  secondary_color: string
  logo_url?: string
  atelier_name?: string
  updated_at: string
}

export interface FinancialSettings {
  id: string
  organization_id: string
  // Formas de pagamento ativas
  payment_methods: {
    dinheiro: boolean
    pix: boolean
    credito: boolean
    debito: boolean
    outros: boolean
  }
  // Configurações de juros e multas
  late_fee_percentage?: number
  interest_rate_per_month?: number
  // Configurações de caixa
  cashier_requires_opening: boolean
  cashier_opening_balance_required: boolean
  // Categorias personalizadas
  expense_categories?: string[]
  income_categories?: string[]
  // PIX
  pix_key?: string
  show_pix_key_on_order: boolean
  // Dia do mês em que o ciclo financeiro da organização começa (1-28).
  // Default 1 = mês calendário normal.
  billing_cycle_start_day: number
  // Precificação (plano Pro) — valor-hora padrão e último modo/parâmetro
  // usados na calculadora de preço (ver lib/pricing.ts)
  valor_hora_padrao?: number | null
  pricing_modo_padrao?: 'markup_sobre_venda' | 'multiplicador' | 'manual' | null
  pricing_margem_padrao?: number | null
  pricing_multiplicador_padrao?: number | null
  // Rateio de custo fixo (aluguel, luz, internet...) por serviço
  custo_fixo_mensal?: number | null
  servicos_esperados_mes?: number | null
  updated_at: string
}

export interface NotificationSettings {
  id: string
  organization_id: string
  // Notificações de cliente
  notify_client_birthday: boolean
  notify_order_ready: boolean
  notify_payment_reminder: boolean
  // Notificações internas
  notify_order_delayed: boolean
  notify_low_stock: boolean
  notify_new_client: boolean
  // Configurações de e-mail
  email_notifications_enabled: boolean
  notification_email?: string
  // Antecedência de notificações (dias)
  birthday_reminder_days: number
  payment_reminder_days: number
  order_reminder_days: number
  // Aviso padrão nas OS
  ordem_aviso_ativo: boolean
  ordem_aviso_texto?: string
  // Mensagem de WhatsApp ao avisar que a OS está pronta
  ordem_pronta_texto?: string
  updated_at: string
}

export interface OrderSettings {
  id: string
  organization_id: string
  // Numeração de ordens
  order_prefix?: string
  order_start_number: number
  order_number_format: 'sequential' | 'yearly' | 'monthly'
  // Status personalizados
  custom_statuses?: string[]
  default_status: string
  // Campos obrigatórios
  require_client: boolean
  require_service: boolean
  require_delivery_date: boolean
  require_payment_method: boolean
  // Prazos padrão (dias)
  default_delivery_days: number
  // Impressora
  printer_width: '58mm' | '80mm'
  auto_generate_pdf: boolean
  show_logo_on_print: boolean
  usa_horario_retirada: boolean
  usa_taxa_urgencia: boolean
  usa_contrato_formal: boolean
  clausula_contrato_texto?: string | null
  updated_at: string
}

export interface SystemPreferences {
  id: string
  organization_id: string
  // Preferências de exibição
  date_format: 'dd/MM/yyyy' | 'MM/dd/yyyy' | 'yyyy-MM-dd'
  time_format: '12h' | '24h'
  currency: 'BRL' | 'USD' | 'EUR'
  timezone: string
  language: 'pt-BR' | 'en-US' | 'es-ES'
  // Preferências de interface
  theme: 'light' | 'dark' | 'auto'
  compact_mode: boolean
  show_tooltips: boolean
  // Módulos
  controla_estoque: boolean
  fechamento_automatico_caixa: boolean
  usa_embalagem: boolean
  embalagem_soma_total: boolean
  embalagem_destacar_recibo: boolean
  updated_at: string
}

export interface AllSettings {
  organization: OrganizationSettings
  customization: CustomizationSettings
  financial: FinancialSettings
  notifications: NotificationSettings
  orders: OrderSettings
  system: SystemPreferences
}
