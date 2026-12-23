/**
 * Drizzle ORM Schema — CRM Atelier
 * Fonte da verdade de todas as tabelas PostgreSQL/Supabase.
 * NÃO editar os arquivos em drizzle/migrations/ — são gerados automaticamente.
 *
 * Após alterações: npx drizzle-kit generate && supabase db push
 */

import {
  pgTable,
  uuid,
  text,
  boolean,
  numeric,
  integer,
  timestamp,
  date,
  jsonb,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import { sql, relations } from 'drizzle-orm'

// ─── 1. ORGANIZATIONS ─────────────────────────────────────────────────────────

export const organizations = pgTable('organizations', {
  id:                 uuid('id').primaryKey().defaultRandom(),
  name:               text('name').notNull(),
  slug:               text('slug').notNull().unique(),
  plan:               text('plan').notNull().default('free'),
  subscriptionStatus: text('subscription_status').default('inactive'),
  email:              text('email'),
  phone:              text('phone'),
  cnpj:               text('cnpj'),
  address:            text('address'),
  city:               text('city'),
  state:              text('state'),
  zipCode:            text('zip_code'),
  website:            text('website'),
  logoUrl:            text('logo_url'),
  lifetimeLicense:    boolean('lifetime_license').notNull().default(false),
  asaasCustomerId:    text('asaas_customer_id'),
  asaasSubscriptionId: text('asaas_subscription_id'),
  // Data da próxima cobrança da assinatura — sincronizada do Asaas via webhook,
  // usada para o contador de dias até a renovação no dashboard/sidebar
  subscriptionNextDueDate: date('subscription_next_due_date'),
  // Quando o 1º pagamento da assinatura mensal foi confirmado — marca que o
  // bônus de 60 dias (2 meses pelo preço de 1) já foi aplicado, pra não
  // reaplicar nas renovações seguintes; também exibido na tela de Assinatura
  firstPaymentConfirmedAt: timestamp('first_payment_confirmed_at', { withTimezone: true }),
  // Meio de pagamento da assinatura — o Asaas rejeita billingType PIX em
  // assinaturas recorrentes (só aceita em cobrança avulsa), então PIX nunca
  // tem asaasSubscriptionId: cada ciclo é uma cobrança avulsa nova, gerada
  // pelo cron em app/api/cron/generate-pix-renewal. Este campo é o que
  // diferencia os dois fluxos (ver app/api/checkout/asaas e o webhook).
  asaasBillingType:   text('asaas_billing_type'), // 'PIX' | 'CREDIT_CARD' | null
  // Ciclo da assinatura PIX avulsa (mensal/anual) — para cartão o ciclo vem
  // da subscription no Asaas; para PIX não existe subscription, então
  // precisa ser persistido aqui para o cron saber de quanto em quanto
  // tempo gerar a próxima cobrança
  asaasCycle:         text('asaas_cycle'), // 'MONTHLY' | 'YEARLY' | null
  instagram:          text('instagram'),
  facebook:           text('facebook'),
  twitter:            text('twitter'),
  tiktok:             text('tiktok'),
  kwai:               text('kwai'),
  // Descadastro de emails de marketing/retenção (reengajamento, uso-baixo,
  // novidades, bônus-acabando) via link assinado no rodapé desses templates —
  // ver lib/email/unsubscribe-token.ts e app/api/unsubscribe. Não afeta
  // emails transacionais (pagamento, senha, convite, boas-vindas) nem o
  // aviso de limite do plano Free, que são operacionais, não marketing.
  marketingOptOut:    boolean('marketing_opt_out').notNull().default(false),
  marketingOptOutAt:  timestamp('marketing_opt_out_at', { withTimezone: true }),
  createdAt:          timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt:          timestamp('updated_at', { withTimezone: true }).defaultNow(),
})

// ─── 2. PROFILES (substitui users — vinculado a auth.users) ───────────────────

export type UserPermissions = {
  clientes?: boolean
  ordens_servico?: boolean
  servicos?: boolean
  financeiro?: boolean
  estoque?: boolean
  fornecedores?: boolean
  configuracoes?: boolean
  relatorios?: boolean
}

export const profiles = pgTable('profiles', {
  id:             uuid('id').primaryKey(), // mesmo UUID do auth.users
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  fullName:       text('full_name'),
  role:           text('role').notNull().default('owner'),
  isOwner:        boolean('is_owner').notNull().default(false),
  isMaster:       boolean('is_master').notNull().default(false),
  permissions:    jsonb('permissions').notNull().default({}).$type<UserPermissions>(),
  createdAt:      timestamp('created_at', { withTimezone: true }).defaultNow(),
  // Último acesso real à plataforma (qualquer requireAuth() bem-sucedido),
  // gravado no máximo 1x/dia — distinto de "última atividade de negócio"
  // (OS/pagamento/caixa) usada em app/api/admin/organizations/route.ts
  lastSeenAt:     timestamp('last_seen_at', { withTimezone: true }),
}, (t) => [
  index('idx_profiles_org').on(t.organizationId),
])

// ─── 3. USAGE METRICS ─────────────────────────────────────────────────────────

export const usageMetrics = pgTable('usage_metrics', {
  id:                uuid('id').primaryKey().defaultRandom(),
  organizationId:    uuid('organization_id').notNull().unique().references(() => organizations.id, { onDelete: 'cascade' }),
  clientsCount:      integer('clients_count').notNull().default(0),
  ordersCount:       integer('orders_count').notNull().default(0),
  usersCount:        integer('users_count').notNull().default(1),
  totalClientsEver:  integer('total_clients_ever').notNull().default(0),
  totalOrdersEver:   integer('total_orders_ever').notNull().default(0),
  updatedAt:         timestamp('updated_at', { withTimezone: true }).defaultNow(),
})

// ─── 4. CUSTOMIZATION SETTINGS ────────────────────────────────────────────────

export const customizationSettings = pgTable('customization_settings', {
  id:             uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().unique().references(() => organizations.id, { onDelete: 'cascade' }),
  primaryColor:   text('primary_color').notNull().default('#3b82f6'),
  secondaryColor: text('secondary_color').notNull().default('#10b981'),
  logoUrl:        text('logo_url'),
  atelierName:    text('atelier_name'),
  updatedAt:      timestamp('updated_at', { withTimezone: true }).defaultNow(),
})

// ─── 5. ORG CLIENTS ───────────────────────────────────────────────────────────

export const orgClients = pgTable('org_clients', {
  id:             uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  nome:           text('nome').notNull(),
  telefone:       text('telefone'),
  email:          text('email'),
  dataNascimento: date('data_nascimento'),
  observacoes:    text('observacoes'),
  cep:            text('cep'),
  logradouro:     text('logradouro'),
  numero:         text('numero'),
  complemento:    text('complemento'),
  bairro:         text('bairro'),
  cidade:         text('cidade'),
  estado:         text('estado'),
  dataCadastro:   timestamp('data_cadastro', { withTimezone: true }).defaultNow(),
  createdAt:      timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_clients_org').on(t.organizationId),
])

// ─── 6. ORG SERVICES ──────────────────────────────────────────────────────────

export const orgServices = pgTable('org_services', {
  id:                   uuid('id').primaryKey().defaultRandom(),
  organizationId:       uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  nome:                 text('nome').notNull(),
  descricao:            text('descricao'),
  preco:                numeric('preco', { precision: 10, scale: 2 }).notNull().default('0'),
  categoria:            text('categoria'),
  tempoEstimado:        text('tempo_estimado'),
  // Horas de trabalho numéricas — substitui tempoEstimado (texto livre)
  // como campo principal do formulário a partir de agora. tempoEstimado
  // continua existindo só para exibir serviços cadastrados antes dessa
  // mudança (nunca migrado automaticamente — texto livre inconsistente
  // demais pra converter com segurança: "1 hora", "30 minutos", "2", "15"...)
  horasTrabalho:        numeric('horas_trabalho', { precision: 6, scale: 2 }),
  materiais:            text('materiais'),
  materiaisJson:        jsonb('materiais_json'),
  custoMateriais:       numeric('custo_materiais', { precision: 10, scale: 2 }),
  observacoesTecnicas:  text('observacoes_tecnicas'),
  nivelDificuldade:     text('nivel_dificuldade'),
  tempoMinimo:          text('tempo_minimo'),
  tempoMaximo:          text('tempo_maximo'),
  ativo:                boolean('ativo').notNull().default(true),
  createdAt:            timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_services_org').on(t.organizationId),
  index('idx_services_active').on(t.organizationId, t.ativo),
])

// ─── 7. ORG SERVICE ORDERS ────────────────────────────────────────────────────

export const orgServiceOrders = pgTable('org_service_orders', {
  id:                 uuid('id').primaryKey().defaultRandom(),
  numero:             integer('numero').notNull(),
  organizationId:     uuid('organization_id').notNull().references(() => organizations.id),
  clientId:           uuid('client_id').references(() => orgClients.id, { onDelete: 'set null' }),
  status:             text('status').notNull().default('pendente'),
  valorTotal:         numeric('valor_total', { precision: 10, scale: 2 }).notNull().default('0'),
  valorEntrada:       numeric('valor_entrada', { precision: 10, scale: 2 }).notNull().default('0'),
  valorPago:          numeric('valor_pago', { precision: 10, scale: 2 }).notNull().default('0'),
  statusPagamento:    text('status_pagamento').notNull().default('pendente'),
  descontoValor:      numeric('desconto_valor', { precision: 10, scale: 2 }).notNull().default('0'),
  descontoPercentual: numeric('desconto_percentual', { precision: 5, scale: 2 }).notNull().default('0'),
  // Taxa de urgência de entrega, opcional — exibida só quando o toggle
  // usa_taxa_urgencia estiver ligado em org_system_preferences; soma ao
  // subtotal da OS antes do desconto (mesma regra de Embalagem)
  taxaUrgenciaTipo:       text('taxa_urgencia_tipo'), // 'percentual' | 'valor'
  taxaUrgenciaPercentual: numeric('taxa_urgencia_percentual', { precision: 5, scale: 2 }),
  taxaUrgenciaValor:      numeric('taxa_urgencia_valor', { precision: 10, scale: 2 }),
  dataAbertura:       timestamp('data_abertura', { withTimezone: true }).defaultNow(),
  dataPrevista:       date('data_prevista'),
  // Horário de retirada (HH:MM), opcional — exibido só quando o toggle
  // usa_horario_retirada estiver ligado em org_order_settings
  horaRetirada:       text('hora_retirada'),
  dataConclusao:      timestamp('data_conclusao', { withTimezone: true }),
  formaPagamento:     text('forma_pagamento'),
  observacoes:        text('observacoes'),
  notasInternas:      text('notas_internas'),
  defaultMessage:     text('default_message'),
  // Quem abriu a OS e quem a concluiu — útil em equipes com mais de um usuário
  // pra saber quem atendeu/fechou cada ordem, sem depender de log externo
  createdByUserId:    uuid('created_by_user_id').references(() => profiles.id, { onDelete: 'set null' }),
  concludedByUserId:  uuid('concluded_by_user_id').references(() => profiles.id, { onDelete: 'set null' }),
  createdAt:          timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_orders_org').on(t.organizationId),
  index('idx_orders_client').on(t.clientId),
  index('idx_orders_status').on(t.status),
  index('idx_orders_data').on(t.dataAbertura),
  index('idx_orders_org_status').on(t.organizationId, t.status),
  uniqueIndex('uq_order_numero_org').on(t.organizationId, t.numero),
  index('idx_orders_created_by').on(t.createdByUserId),
  index('idx_orders_concluded_by').on(t.concludedByUserId),
])

// ─── 8. ORG SERVICE ORDER ITEMS ───────────────────────────────────────────────

export const orgServiceOrderItems = pgTable('org_service_order_items', {
  id:            uuid('id').primaryKey().defaultRandom(),
  orderId:       uuid('order_id').notNull().references(() => orgServiceOrders.id, { onDelete: 'cascade' }),
  serviceId:     uuid('service_id').references(() => orgServices.id, { onDelete: 'set null' }),
  serviceNome:   text('service_nome').notNull(),
  quantidade:    integer('quantidade').notNull().default(1),
  valorUnitario: numeric('valor_unitario', { precision: 10, scale: 2 }).notNull(),
  valorTotal:    numeric('valor_total', { precision: 10, scale: 2 }).notNull(),
  observacoes:   text('observacoes'),
  createdAt:     timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_order_items_order').on(t.orderId),
  index('idx_order_items_service').on(t.serviceId),
])

// ─── 9.1. ORG SERVICE ORDER EMBALAGENS ────────────────────────────────────────

export const orgServiceOrderEmbalagens = pgTable('org_service_order_embalagens', {
  id:             uuid('id').primaryKey().defaultRandom(),
  orderId:        uuid('order_id').notNull().references(() => orgServiceOrders.id, { onDelete: 'cascade' }),
  productId:      uuid('product_id'),
  nome:           text('nome').notNull(),
  quantidade:     numeric('quantidade', { precision: 10, scale: 3 }).notNull().default('1'),
  unidade:        text('unidade').default('un'),
  // snapshot do preco_custo do produto no momento em que foi adicionada —
  // editar o preço do produto depois não deve alterar o valor já cobrado
  // em OS passadas
  precoUnitario:  numeric('preco_unitario', { precision: 10, scale: 2 }),
  createdAt:      timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_order_embalagens_order').on(t.orderId),
])

// ─── 10. ORG SERVICE ORDER HISTORY ────────────────────────────────────────────

export const orgServiceOrderHistory = pgTable('org_service_order_history', {
  id:             uuid('id').primaryKey().defaultRandom(),
  orderId:        uuid('order_id').notNull().references(() => orgServiceOrders.id, { onDelete: 'cascade' }),
  organizationId: uuid('organization_id').notNull(),
  userEmail:      text('user_email').notNull(),
  campoAlterado:  text('campo_alterado').notNull(),
  valorAnterior:  text('valor_anterior'),
  valorNovo:      text('valor_novo'),
  createdAt:      timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_order_history_order').on(t.orderId),
])

// ─── 11. ORG SERVICE ORDER NOTES ──────────────────────────────────────────────

export const orgServiceOrderNotes = pgTable('org_service_order_notes', {
  id:             uuid('id').primaryKey().defaultRandom(),
  orderId:        uuid('order_id').notNull().references(() => orgServiceOrders.id, { onDelete: 'cascade' }),
  organizationId: uuid('organization_id').notNull(),
  userEmail:      text('user_email').notNull(),
  nota:           text('nota').notNull(),
  createdAt:      timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_order_notes_order').on(t.orderId),
])

// ─── 12. ORG FINANCIAL CATEGORIES ────────────────────────────────────────────

export const orgFinancialCategories = pgTable('org_financial_categories', {
  id:             uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  nome:           text('nome').notNull(),
  tipo:           text('tipo').notNull(),
  cor:            text('cor'),
  descricao:      text('descricao'),
  ativo:          boolean('ativo').notNull().default(true),
  createdAt:      timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt:      timestamp('updated_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_financial_categories_org').on(t.organizationId),
])

// ─── 13. ORG PAYMENT METHODS ──────────────────────────────────────────────────

export const orgPaymentMethods = pgTable('org_payment_methods', {
  id:             uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  nome:           text('nome').notNull(),
  tipo:           text('tipo'),
  color:          text('color'),
  icon:           text('icon'),
  isDefault:      boolean('is_default').notNull().default(false),
  ativo:          boolean('ativo').notNull().default(true),
  sortOrder:      integer('sort_order').notNull().default(0),
  createdAt:      timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt:      timestamp('updated_at', { withTimezone: true }).defaultNow(),
})

// ─── 14. ORG SUPPLIERS ────────────────────────────────────────────────────────

export const orgSuppliers = pgTable('org_suppliers', {
  id:             uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  nome:           text('nome').notNull(),
  contato:        text('contato'),
  telefone:       text('telefone'),
  email:          text('email'),
  cnpj:           text('cnpj'),
  endereco:       text('endereco'),
  observacoes:    text('observacoes'),
  ativo:          boolean('ativo').notNull().default(true),
  createdAt:      timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt:      timestamp('updated_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_suppliers_org').on(t.organizationId),
])

// ─── 15. ORG RECEIVABLES ──────────────────────────────────────────────────────

export const orgReceivables = pgTable('org_receivables', {
  id:              uuid('id').primaryKey().defaultRandom(),
  organizationId:  uuid('organization_id').notNull().references(() => organizations.id),
  serviceOrderId:  uuid('service_order_id').references(() => orgServiceOrders.id, { onDelete: 'set null' }),
  clientId:        uuid('client_id').references(() => orgClients.id, { onDelete: 'no action' }),
  categoryId:      uuid('category_id').references(() => orgFinancialCategories.id, { onDelete: 'no action' }),
  paymentMethodId: uuid('payment_method_id').references(() => orgPaymentMethods.id, { onDelete: 'no action' }),
  descricao:       text('descricao').notNull(),
  valor:           numeric('valor', { precision: 10, scale: 2 }).notNull(),
  dataVencimento:  date('data_vencimento').notNull(),
  dataRecebimento: date('data_recebimento'),
  status:          text('status').notNull().default('pendente'),
  observacoes:     text('observacoes'),
  createdAt:       timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt:       timestamp('updated_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_receivables_org').on(t.organizationId),
  index('idx_receivables_status').on(t.status),
  index('idx_receivables_venc').on(t.dataVencimento),
  index('idx_receivables_org_status').on(t.organizationId, t.status),
  // Garante no máximo 1 receivable por OS — evita duplicata em corrida de
  // requisições concorrentes ao sincronizar OS pendentes (ver sync-receivables.ts)
  uniqueIndex('uq_receivables_service_order').on(t.serviceOrderId).where(sql`service_order_id IS NOT NULL`),
  index('idx_receivables_client').on(t.clientId),
  index('idx_receivables_category').on(t.categoryId),
  index('idx_receivables_payment_method').on(t.paymentMethodId),
])

// ─── 16. ORG PAYABLES ─────────────────────────────────────────────────────────

export const orgPayables = pgTable('org_payables', {
  id:                  uuid('id').primaryKey().defaultRandom(),
  organizationId:      uuid('organization_id').notNull().references(() => organizations.id),
  supplierId:          uuid('supplier_id').references(() => orgSuppliers.id, { onDelete: 'set null' }),
  categoryId:          uuid('category_id').references(() => orgFinancialCategories.id, { onDelete: 'no action' }),
  recurringExpenseId:  uuid('recurring_expense_id').references(() => orgRecurringExpenses.id, { onDelete: 'set null' }),
  descricao:           text('descricao').notNull(),
  valor:               numeric('valor', { precision: 10, scale: 2 }).notNull(),
  dataVencimento:      date('data_vencimento').notNull(),
  dataPagamento:       date('data_pagamento'),
  status:              text('status').notNull().default('pendente'),
  categoria:           text('categoria'),
  formaPagamento:      text('forma_pagamento'),
  observacoes:         text('observacoes'),
  createdAt:           timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt:           timestamp('updated_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_payables_org').on(t.organizationId),
  index('idx_payables_status').on(t.status),
  index('idx_payables_venc').on(t.dataVencimento),
  index('idx_payables_org_status').on(t.organizationId, t.status),
  index('idx_payables_recurring').on(t.recurringExpenseId),
  index('idx_payables_supplier').on(t.supplierId),
  index('idx_payables_category').on(t.categoryId),
])

// ─── 16b. ORG RECURRING EXPENSES ────────────────────────────────────────────────
// Template de despesa recorrente (ex: aluguel, energia, água). O valor de cada
// mês é registrado normalmente em org_payables e pode variar sem afetar o
// template — o valor aqui é só a sugestão inicial usada ao gerar a próxima conta.

export const orgRecurringExpenses = pgTable('org_recurring_expenses', {
  id:                uuid('id').primaryKey().defaultRandom(),
  organizationId:    uuid('organization_id').notNull().references(() => organizations.id),
  supplierId:        uuid('supplier_id').references(() => orgSuppliers.id, { onDelete: 'set null' }),
  categoryId:        uuid('category_id').references(() => orgFinancialCategories.id, { onDelete: 'no action' }),
  descricao:         text('descricao').notNull(),
  valorPadrao:       numeric('valor_padrao', { precision: 10, scale: 2 }).notNull(),
  diaVencimento:     integer('dia_vencimento').notNull(),
  formaPagamento:    text('forma_pagamento'),
  ativo:             boolean('ativo').notNull().default(true),
  ultimaGeracaoMes:  date('ultima_geracao_mes'),
  createdAt:         timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt:         timestamp('updated_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_recurring_expenses_org').on(t.organizationId),
  index('idx_recurring_expenses_ativo').on(t.ativo),
  index('idx_recurring_expenses_supplier').on(t.supplierId),
  index('idx_recurring_expenses_category').on(t.categoryId),
])

// ─── 17. ORG TRANSACTIONS ─────────────────────────────────────────────────────

export const orgTransactions = pgTable('org_transactions', {
  id:              uuid('id').primaryKey().defaultRandom(),
  organizationId:  uuid('organization_id').notNull().references(() => organizations.id),
  tipo:            text('tipo').notNull(),
  descricao:       text('descricao').notNull(),
  valor:           numeric('valor', { precision: 10, scale: 2 }).notNull(),
  dataTransacao:   date('data_transacao').notNull(),
  categoryId:      uuid('category_id').references(() => orgFinancialCategories.id, { onDelete: 'no action' }),
  paymentMethodId: uuid('payment_method_id').references(() => orgPaymentMethods.id, { onDelete: 'no action' }),
  receivableId:    uuid('receivable_id').references(() => orgReceivables.id, { onDelete: 'set null' }),
  payableId:       uuid('payable_id').references(() => orgPayables.id, { onDelete: 'set null' }),
  // Vincula a transação à OS de origem (entrada na abertura, pagamento na
  // conclusão) — permite listar todos os pagamentos parciais de uma mesma OS,
  // cada um com sua própria forma de pagamento (ver paymentMethodId acima)
  serviceOrderId:  uuid('service_order_id').references(() => orgServiceOrders.id, { onDelete: 'set null' }),
  observacoes:     text('observacoes'),
  createdAt:       timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_transactions_org').on(t.organizationId),
  index('idx_transactions_data').on(t.dataTransacao),
  index('idx_transactions_org_date').on(t.organizationId, t.dataTransacao),
  index('idx_transactions_order').on(t.serviceOrderId),
  index('idx_transactions_category').on(t.categoryId),
  index('idx_transactions_payment_method').on(t.paymentMethodId),
  index('idx_transactions_receivable').on(t.receivableId),
  index('idx_transactions_payable').on(t.payableId),
])

// ─── 18. ORG CASHIERS ─────────────────────────────────────────────────────────

export const orgCashiers = pgTable('org_cashiers', {
  id:             uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  nome:           text('nome').notNull(),
  descricao:      text('descricao'),
  chavePix:       text('chave_pix'),
  ativo:          boolean('ativo').notNull().default(true),
  isDefault:      boolean('is_default').notNull().default(false),
  createdAt:      timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt:      timestamp('updated_at', { withTimezone: true }).defaultNow(),
})

// ─── 19. ORG CASHIER SESSIONS ─────────────────────────────────────────────────

export const orgCashierSessions = pgTable('org_cashier_sessions', {
  id:                    uuid('id').primaryKey().defaultRandom(),
  organizationId:        uuid('organization_id').notNull().references(() => organizations.id),
  caixaId:               uuid('caixa_id').notNull().references(() => orgCashiers.id, { onDelete: 'cascade' }),
  usuarioAberturaId:     uuid('usuario_abertura_id').references(() => profiles.id, { onDelete: 'no action' }),
  usuarioFechamentoId:   uuid('usuario_fechamento_id').references(() => profiles.id, { onDelete: 'no action' }),
  dataAbertura:          timestamp('data_abertura', { withTimezone: true }).defaultNow(),
  dataFechamento:        timestamp('data_fechamento', { withTimezone: true }),
  saldoInicial:          numeric('saldo_inicial', { precision: 10, scale: 2 }).notNull().default('0'),
  saldoEsperado:         numeric('saldo_esperado', { precision: 10, scale: 2 }),
  saldoReal:             numeric('saldo_real', { precision: 10, scale: 2 }),
  diferenca:             numeric('diferenca', { precision: 10, scale: 2 }),
  status:                text('status').notNull().default('aberto'),
  observacoesAbertura:   text('observacoes_abertura'),
  observacoesFechamento: text('observacoes_fechamento'),
  createdAt:             timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt:             timestamp('updated_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_cashier_sessions_org').on(t.organizationId),
  index('idx_cashier_sessions_usuario_abertura').on(t.usuarioAberturaId),
  index('idx_cashier_sessions_usuario_fechamento').on(t.usuarioFechamentoId),
])

// ─── 20. ORG CASHIER MOVEMENTS ────────────────────────────────────────────────

export const orgCashierMovements = pgTable('org_cashier_movements', {
  id:               uuid('id').primaryKey().defaultRandom(),
  organizationId:   uuid('organization_id').notNull().references(() => organizations.id),
  sessaoId:         uuid('sessao_id').notNull().references(() => orgCashierSessions.id, { onDelete: 'cascade' }),
  tipo:             text('tipo').notNull(),
  valor:            numeric('valor', { precision: 10, scale: 2 }).notNull(),
  descricao:        text('descricao').notNull(),
  metodoPagamentoId: uuid('metodo_pagamento_id').references(() => orgPaymentMethods.id, { onDelete: 'no action' }),
  referenciaId:     uuid('referencia_id'),
  referenciaTipo:   text('referencia_tipo'),
  usuarioId:        uuid('usuario_id').references(() => profiles.id, { onDelete: 'no action' }),
  dataMovimento:    timestamp('data_movimento', { withTimezone: true }).defaultNow(),
  observacoes:      text('observacoes'),
  createdAt:        timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_cashier_movements_org').on(t.organizationId),
  index('idx_cashier_movements_sessao').on(t.sessaoId),
  index('idx_cashier_movements_usuario').on(t.usuarioId),
  index('idx_cashier_movements_metodo_pagamento').on(t.metodoPagamentoId),
])

// ─── 21. ORG CASHIER RECONCILIATIONS ──────────────────────────────────────────

export const orgCashierReconciliations = pgTable('org_cashier_reconciliations', {
  id:               uuid('id').primaryKey().defaultRandom(),
  organizationId:   uuid('organization_id').notNull().references(() => organizations.id),
  sessaoId:         uuid('sessao_id').notNull().references(() => orgCashierSessions.id, { onDelete: 'cascade' }),
  metodoPagamentoId: uuid('metodo_pagamento_id').notNull().references(() => orgPaymentMethods.id),
  valorEsperado:    numeric('valor_esperado', { precision: 10, scale: 2 }).notNull().default('0'),
  valorInformado:   numeric('valor_informado', { precision: 10, scale: 2 }).notNull().default('0'),
  diferenca:        numeric('diferenca', { precision: 10, scale: 2 }),
  observacoes:      text('observacoes'),
  createdAt:        timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_cashier_reconciliations_org').on(t.organizationId),
  index('idx_cashier_reconciliations_sessao').on(t.sessaoId),
  index('idx_cashier_reconciliations_metodo_pagamento').on(t.metodoPagamentoId),
])

// ─── 22. ORG ORDER SETTINGS ───────────────────────────────────────────────────

export const orgOrderSettings = pgTable('org_order_settings', {
  id:                   uuid('id').primaryKey().defaultRandom(),
  organizationId:       uuid('organization_id').notNull().unique().references(() => organizations.id, { onDelete: 'cascade' }),
  orderPrefix:          text('order_prefix').default('OS'),
  orderStartNumber:     integer('order_start_number').notNull().default(1),
  orderNumberFormat:    text('order_number_format').notNull().default('sequential'),
  defaultStatus:        text('default_status').notNull().default('pendente'),
  requireClient:        boolean('require_client').notNull().default(true),
  requireService:       boolean('require_service').notNull().default(true),
  requireDeliveryDate:  boolean('require_delivery_date').notNull().default(true),
  requirePaymentMethod: boolean('require_payment_method').notNull().default(false),
  defaultDeliveryDays:  integer('default_delivery_days').notNull().default(7),
  defaultMessage:       text('default_message'),
  printerWidth:         text('printer_width').notNull().default('80mm'),
  autoGeneratePdf:      boolean('auto_generate_pdf').notNull().default(true),
  showLogoOnPrint:      boolean('show_logo_on_print').notNull().default(false),
  usaHorarioRetirada:   boolean('usa_horario_retirada').notNull().default(false),
  usaTaxaUrgencia:      boolean('usa_taxa_urgencia').notNull().default(false),
  usaContratoFormal:      boolean('usa_contrato_formal').notNull().default(false),
  clausulaContratoTexto: text('clausula_contrato_texto'),
  updatedAt:            timestamp('updated_at', { withTimezone: true }).defaultNow(),
})

// ─── 23. ORG FINANCIAL SETTINGS ───────────────────────────────────────────────

export const orgFinancialSettings = pgTable('org_financial_settings', {
  id:                          uuid('id').primaryKey().defaultRandom(),
  organizationId:              uuid('organization_id').notNull().unique().references(() => organizations.id, { onDelete: 'cascade' }),
  paymentMethodsJson:          jsonb('payment_methods_json').notNull().default(
    sql`'{"dinheiro":true,"pix":true,"credito":true,"debito":true,"outros":true}'::jsonb`
  ),
  lateFeePercentage:           numeric('late_fee_percentage', { precision: 5, scale: 2 }),
  interestRatePerMonth:        numeric('interest_rate_per_month', { precision: 5, scale: 2 }),
  cashierRequiresOpening:      boolean('cashier_requires_opening').notNull().default(true),
  cashierOpeningBalanceRequired: boolean('cashier_opening_balance_required').notNull().default(false),
  expenseCategoriesJson:       jsonb('expense_categories_json').default(sql`'[]'::jsonb`),
  incomeCategoriesJson:        jsonb('income_categories_json').default(sql`'[]'::jsonb`),
  pixKey:                      text('pix_key'),
  showPixKeyOnOrder:           boolean('show_pix_key_on_order').notNull().default(false),
  autoLaunchSubscription:      boolean('auto_launch_subscription').notNull().default(false),
  // Dia do mês em que o ciclo financeiro da organização começa (1-28, nunca
  // 29-31 — evita ambiguidade em meses com menos dias). Default 1 = mês
  // calendário normal, comportamento idêntico ao que já existia antes deste
  // campo. "Mês" nos relatórios financeiros (/api/financial/stats) passa a
  // significar esse ciclo em vez do 1º-ao-último-dia quando != 1.
  billingCycleStartDay:        integer('billing_cycle_start_day').notNull().default(1),
  // Precificação (plano Pro) — valor-hora padrão e último modo/parâmetro
  // usados na calculadora de preço, pra pré-selecionar da próxima vez
  valorHoraPadrao:             numeric('valor_hora_padrao', { precision: 10, scale: 2 }),
  pricingModoPadrao:           text('pricing_modo_padrao'), // 'markup_sobre_venda' | 'multiplicador' | 'manual'
  pricingMargemPadrao:         numeric('pricing_margem_padrao', { precision: 5, scale: 2 }),
  pricingMultiplicadorPadrao:  numeric('pricing_multiplicador_padrao', { precision: 5, scale: 2 }),
  // Rateio de custo fixo (aluguel, luz, internet...) na precificação — erro
  // comum apontado por Sebrae/Itaú Empresas é cobrar só material + mão de
  // obra e nunca recuperar o custo fixo do negócio
  custoFixoMensal:             numeric('custo_fixo_mensal', { precision: 10, scale: 2 }),
  servicosEsperadosMes:        integer('servicos_esperados_mes'),
  updatedAt:                   timestamp('updated_at', { withTimezone: true }).defaultNow(),
})

// ─── 24. ORG NOTIFICATION SETTINGS ───────────────────────────────────────────

export const orgNotificationSettings = pgTable('org_notification_settings', {
  id:                        uuid('id').primaryKey().defaultRandom(),
  organizationId:            uuid('organization_id').notNull().unique().references(() => organizations.id, { onDelete: 'cascade' }),
  notifyClientBirthday:      boolean('notify_client_birthday').notNull().default(true),
  notifyOrderReady:          boolean('notify_order_ready').notNull().default(true),
  notifyPaymentReminder:     boolean('notify_payment_reminder').notNull().default(true),
  notifyOrderDelayed:        boolean('notify_order_delayed').notNull().default(true),
  notifyLowStock:            boolean('notify_low_stock').notNull().default(false),
  notifyNewClient:           boolean('notify_new_client').notNull().default(false),
  emailNotificationsEnabled: boolean('email_notifications_enabled').notNull().default(false),
  notificationEmail:         text('notification_email'),
  birthdayReminderDays:      integer('birthday_reminder_days').notNull().default(7),
  paymentReminderDays:       integer('payment_reminder_days').notNull().default(3),
  orderReminderDays:         integer('order_reminder_days').notNull().default(1),
  ordemAvisoAtivo:           boolean('ordem_aviso_ativo').notNull().default(false),
  ordemAvisoTexto:           text('ordem_aviso_texto'),
  // Mensagem de WhatsApp enviada ao avisar que a OS está pronta para retirada
  // (botão "Avisar que está pronta") — null usa o texto padrão embutido no
  // código (ver notifyOrderReady em components/dashboard/order-utils.ts)
  ordemProntaTexto:          text('ordem_pronta_texto'),
  updatedAt:                 timestamp('updated_at', { withTimezone: true }).defaultNow(),
})

// ─── 25. ORG SYSTEM PREFERENCES ──────────────────────────────────────────────

export const orgSystemPreferences = pgTable('org_system_preferences', {
  id:             uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().unique().references(() => organizations.id, { onDelete: 'cascade' }),
  dateFormat:     text('date_format').notNull().default('dd/MM/yyyy'),
  timeFormat:     text('time_format').notNull().default('24h'),
  currency:       text('currency').notNull().default('BRL'),
  timezone:       text('timezone').notNull().default('America/Sao_Paulo'),
  language:       text('language').notNull().default('pt-BR'),
  theme:          text('theme').notNull().default('light'),
  compactMode:      boolean('compact_mode').notNull().default(false),
  showTooltips:     boolean('show_tooltips').notNull().default(true),
  controlaEstoque:            boolean('controla_estoque').notNull().default(false),
  fechamentoAutomaticoCaixa:  boolean('fechamento_automatico_caixa').notNull().default(true),
  usaEmbalagem:               boolean('usa_embalagem').notNull().default(false),
  embalagemSomaTotal:         boolean('embalagem_soma_total').notNull().default(false),
  embalagemDestacarRecibo:    boolean('embalagem_destacar_recibo').notNull().default(false),
  updatedAt:                  timestamp('updated_at', { withTimezone: true }).defaultNow(),
})

// ─── 25.1. ORG PRODUCT CATEGORIES ─────────────────────────────────────────────

export const orgProductCategories = pgTable('org_product_categories', {
  id:             uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  nome:           text('nome').notNull(),
  cor:            text('cor'),
  ativo:          boolean('ativo').notNull().default(true),
  createdAt:      timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt:      timestamp('updated_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_product_categories_org').on(t.organizationId),
  // Índice único case-insensitive — 'Tecidos' e 'tecidos' não podem coexistir
  // na mesma organização (uq_product_categories_org_nome_ci no banco)
  uniqueIndex('uq_product_categories_org_nome_ci').on(t.organizationId, sql`lower(${t.nome})`),
])

// ─── 26. ORG PRODUCTS (Estoque) ───────────────────────────────────────────────

export const orgProducts = pgTable('org_products', {
  id:               uuid('id').primaryKey().defaultRandom(),
  organizationId:   uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  nome:             text('nome').notNull(),
  descricao:        text('descricao'),
  // Mantida apenas por compatibilidade com dados antigos — o cadastro atual
  // de categoria usa categoryId (org_product_categories). Não escrever aqui
  // em código novo.
  categoria:        text('categoria'),
  categoryId:       uuid('category_id').references(() => orgProductCategories.id, { onDelete: 'set null' }),
  unidade:          text('unidade').notNull().default('un'),
  quantidadeAtual:  numeric('quantidade_atual', { precision: 10, scale: 3 }).notNull().default('0'),
  quantidadeMinima: numeric('quantidade_minima', { precision: 10, scale: 3 }).notNull().default('0'),
  precoCusto:       numeric('preco_custo', { precision: 10, scale: 2 }),
  codigoBarras:     text('codigo_barras'),
  isEmbalagem:      boolean('is_embalagem').notNull().default(false),
  ativo:            boolean('ativo').notNull().default(true),
  createdAt:        timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt:        timestamp('updated_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_products_org').on(t.organizationId),
  index('idx_products_active').on(t.organizationId, t.ativo),
  index('idx_products_category').on(t.categoryId),
])

// ─── 27. ORG STOCK ENTRIES ────────────────────────────────────────────────────

export const orgStockEntries = pgTable('org_stock_entries', {
  id:             uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  supplierId:     uuid('supplier_id').references(() => orgSuppliers.id),
  tipo:           text('tipo').notNull().default('manual'),
  numeroNota:     text('numero_nota'),
  serieNota:      text('serie_nota'),
  chaveAcesso:    text('chave_acesso'),
  emitenteCnpj:   text('emitente_cnpj'),
  emitenteNome:   text('emitente_nome'),
  dataEmissao:    timestamp('data_emissao', { withTimezone: true }),
  valorTotal:     numeric('valor_total', { precision: 10, scale: 2 }),
  observacoes:    text('observacoes'),
  createdAt:      timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_stock_entries_org').on(t.organizationId),
  index('idx_stock_entries_supplier').on(t.supplierId),
])

// ─── 28. ORG STOCK ENTRY ITEMS ────────────────────────────────────────────────

export const orgStockEntryItems = pgTable('org_stock_entry_items', {
  id:            uuid('id').primaryKey().defaultRandom(),
  entryId:       uuid('entry_id').notNull().references(() => orgStockEntries.id, { onDelete: 'cascade' }),
  productId:     uuid('product_id').references(() => orgProducts.id),
  produtoNome:   text('produto_nome').notNull(),
  quantidade:    numeric('quantidade', { precision: 10, scale: 3 }).notNull(),
  unidade:       text('unidade').notNull().default('un'),
  precoUnitario: numeric('preco_unitario', { precision: 10, scale: 2 }),
  precoTotal:    numeric('preco_total', { precision: 10, scale: 2 }),
}, (t) => [
  index('idx_stock_entry_items_entry').on(t.entryId),
  index('idx_stock_entry_items_product').on(t.productId),
])

// ─── 29. PLANS ────────────────────────────────────────────────────────────────

export const plans = pgTable('plans', {
  id:           uuid('id').primaryKey().defaultRandom(),
  slug:         text('slug').notNull().unique(),
  name:         text('name').notNull(),
  description:  text('description'),
  price:        numeric('price', { precision: 10, scale: 2 }).notNull().default('0'),
  priceAnnual:  numeric('price_annual', { precision: 10, scale: 2 }),
  annualNote:   text('annual_note'),
  badge:        text('badge'),
  isFeatured:   boolean('is_featured').notNull().default(false),
  isActive:     boolean('is_active').notNull().default(true),
  featuresJson: jsonb('features_json'),
  ctaText:      text('cta_text').default('Criar conta'),
  ctaUrl:       text('cta_url').default('/cadastro'),
  sortOrder:    integer('sort_order').notNull().default(0),
  createdAt:    timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt:    timestamp('updated_at', { withTimezone: true }).defaultNow(),
})

// ─── 30. ADMIN LOGS ───────────────────────────────────────────────────────────

export const adminLogs = pgTable('admin_logs', {
  id:           uuid('id').primaryKey().defaultRandom(),
  action:       text('action').notNull(),
  resourceType: text('resource_type'),
  resourceId:   text('resource_id'),
  description:  text('description').notNull(),
  adminEmail:   text('admin_email'),
  detailsJson:  jsonb('details_json'),
  createdAt:    timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_admin_logs_created').on(t.createdAt),
  index('idx_admin_logs_action').on(t.action),
  index('idx_admin_logs_resource').on(t.resourceType, t.resourceId),
])

// ─── 30.1. ORG DELETION LOG ───────────────────────────────────────────────────
// Auditoria de exclusões de registros importantes feitas por usuários comuns
// (não-admin) — sobrevive à exclusão do registro original, já que não tem FK
// para ele. Diferente de admin_logs, que só cobre ações do painel master.

export const orgDeletionLog = pgTable('org_deletion_log', {
  id:             uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  userId:         uuid('user_id'),
  userEmail:      text('user_email').notNull(),
  resourceType:   text('resource_type').notNull(),
  resourceId:     uuid('resource_id').notNull(),
  snapshot:       jsonb('snapshot').notNull(),
  createdAt:      timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_deletion_log_org').on(t.organizationId),
  index('idx_deletion_log_resource').on(t.resourceType, t.resourceId),
])

// ─── 31. ADMIN SYSTEM SETTINGS ────────────────────────────────────────────────

export const adminSystemSettings = pgTable('admin_system_settings', {
  key:       text('key').primaryKey(),
  value:     text('value').notNull().default(''),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
  updatedBy: text('updated_by'),
})

// ─── 32. COUPONS ──────────────────────────────────────────────────────────────

export const coupons = pgTable('coupons', {
  id:              uuid('id').primaryKey().defaultRandom(),
  code:            text('code').notNull().unique(),
  description:     text('description'),
  discountType:    text('discount_type').notNull().default('percentage'),
  discountValue:   numeric('discount_value', { precision: 10, scale: 2 }).notNull(),
  // Ciclos extras de acesso de bônus na 1ª cobrança (ex: "2 meses pelo preço de 1" = 1
  // ciclo extra) — adia a próxima cobrança sem alterar o valor. null/0 = sem bônus
  bonusCycles:     integer('bonus_cycles'),
  maxUses:         integer('max_uses'),
  usesCount:       integer('uses_count').notNull().default(0),
  expiresAt:       timestamp('expires_at', { withTimezone: true }),
  isActive:        boolean('is_active').notNull().default(true),
  applicablePlans: jsonb('applicable_plans'),
  createdAt:       timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_coupons_code').on(t.code),
])

// ─── 33. COUPON USAGES ────────────────────────────────────────────────────────

export const couponUsages = pgTable('coupon_usages', {
  id:             uuid('id').primaryKey().defaultRandom(),
  couponId:       uuid('coupon_id').notNull().references(() => coupons.id),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id),
  cpfCnpj:        text('cpf_cnpj'), // CPF/CNPJ do pagador (normalizado, só dígitos) — usado para bloquear reuso do mesmo cupom por pessoa, mesmo em outra conta
  // Assinatura Asaas à qual este uso do cupom se refere — sem isso, o webhook
  // que aplica o bônus de cupom (ver app/api/webhooks/asaas) encontraria o
  // uso mais recente da ORGANIZAÇÃO, mesmo que fosse de uma assinatura
  // anterior já cancelada, aplicando o bônus indevidamente numa assinatura
  // nova sem cupom
  asaasSubscriptionId: text('asaas_subscription_id'),
  // Quando o bônus deste uso foi efetivamente aplicado na assinatura (webhook
  // PAYMENT_CONFIRMED) — null até lá. Sem isso, o bônus de cupom seria
  // reaplicado em TODA renovação da mesma assinatura (a linha nunca é
  // consumida), e o cliente nunca mais pagaria depois da 1ª renovação
  appliedAt:      timestamp('applied_at', { withTimezone: true }),
  usedAt:         timestamp('used_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_coupon_usages_coupon').on(t.couponId),
  index('idx_coupon_usages_org').on(t.organizationId),
  index('idx_coupon_usages_cpf_cnpj').on(t.cpfCnpj),
  // Consultado em todo PAYMENT_CONFIRMED do webhook (ver app/api/webhooks/asaas)
  index('idx_coupon_usages_subscription').on(t.asaasSubscriptionId),
])

// ─── 33a. ASAAS PROCESSED WEBHOOKS ─────────────────────────────────────────────
// Idempotência do webhook do Asaas, independente de qualquer efeito colateral
// (ex: orgPayables só é criado se autoLaunchSubscription estiver ligado, o que
// não protegeria contra dois PAYMENT_CONFIRMED concorrentes do mesmo pagamento
// se a organização tiver essa opção desligada). O insert com constraint única
// abaixo funciona como uma trava atômica: a primeira requisição a inserir
// "vence" e segue o processamento; a segunda recebe erro de conflito e para
// cedo — sem select-then-act, que teria a mesma race condition.
export const asaasProcessedWebhooks = pgTable('asaas_processed_webhooks', {
  id:        uuid('id').primaryKey().defaultRandom(),
  paymentId: text('payment_id').notNull(),
  event:     text('event').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  uniqueIndex('uq_asaas_processed_webhooks_payment_event').on(t.paymentId, t.event),
])

// ─── 33b. CAMPAIGN RUNS ─────────────────────────────────────────────────────────
// Uma linha por execução de disparo (clique em "Disparar"), não por campanha-tipo
// — permite histórico de várias execuções da mesma campanha ao longo do tempo.
export const campaignRuns = pgTable('campaign_runs', {
  id:           uuid('id').primaryKey().defaultRandom(),
  campaign:     text('campaign').notNull(),
  sentCount:    integer('sent_count').notNull().default(0),
  skippedCount: integer('skipped_count').notNull().default(0),
  createdAt:    timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_campaign_runs_campaign').on(t.campaign),
])

// ─── 33c. CAMPAIGN SENDS ────────────────────────────────────────────────────────
// Histórico de envio de campanhas de email (ex: reengajamento de org inativa,
// ver app/api/admin/campaigns). `campaign` identifica qual campanha, permitindo
// reusar esta tabela para campanhas futuras sem criar uma tabela por campanha.
export const campaignSends = pgTable('campaign_sends', {
  id:             uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  campaign:       text('campaign').notNull(),
  runId:          uuid('run_id').references(() => campaignRuns.id, { onDelete: 'set null' }),
  // data.id retornado por resend.emails.send() — chave de correlação com os
  // eventos de abertura/clique recebidos pelo webhook do Resend (ver
  // app/api/webhooks/resend). Null se o envio falhou antes de obter o id.
  resendEmailId:  text('resend_email_id'),
  // Só a primeira ocorrência é gravada (coalesce no UPDATE do webhook) — uma
  // reabertura/recliques não deve mudar a data já registrada, já que a
  // métrica de taxa de abertura/clique conta pessoas, não eventos
  openedAt:       timestamp('opened_at', { withTimezone: true }),
  clickedAt:      timestamp('clicked_at', { withTimezone: true }),
  sentAt:         timestamp('sent_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_campaign_sends_org').on(t.organizationId),
  index('idx_campaign_sends_campaign').on(t.campaign),
  index('idx_campaign_sends_run').on(t.runId),
  index('idx_campaign_sends_resend_email_id').on(t.resendEmailId),
])

// ─── 33d. CAMPAIGN SEGMENTS ─────────────────────────────────────────────────────
// Filtro nomeado e reutilizável (ex: "Uso baixo, parado há 30 dias"),
// independente de qual campanha vai usá-lo. `criteria` é JSON livre — cada tipo
// de campanha interpreta só os campos que fazem sentido pra ele, evitando uma
// coluna por filtro possível (ver app/admin/campaigns/page.tsx).
export const campaignSegments = pgTable('campaign_segments', {
  id:        uuid('id').primaryKey().defaultRandom(),
  name:      text('name').notNull(),
  criteria:  jsonb('criteria').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
})

// ─── 34. ORG MONTHLY GOALS ────────────────────────────────────────────────────

export const orgMonthlyGoals = pgTable('org_monthly_goals', {
  id:                uuid('id').primaryKey().defaultRandom(),
  organizationId:    uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  year:              integer('year').notNull(),
  month:             integer('month').notNull(),
  revenueGoal:       numeric('revenue_goal', { precision: 10, scale: 2 }),
  ordersGoal:        integer('orders_goal'),
  newClientsGoal:    integer('new_clients_goal'),
  createdAt:         timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt:         timestamp('updated_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_goals_org').on(t.organizationId),
  uniqueIndex('uq_goals_org_month').on(t.organizationId, t.year, t.month),
])

// ─── 35. ORG STOCK EXITS ─────────────────────────────────────────────────────

export const orgStockExits = pgTable('org_stock_exits', {
  id:             uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  serviceOrderId: uuid('service_order_id').references(() => orgServiceOrders.id, { onDelete: 'set null' }),
  tipo:           text('tipo').notNull().default('manual'),
  observacoes:    text('observacoes'),
  createdAt:      timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt:      timestamp('updated_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_stock_exits_org').on(t.organizationId),
  index('idx_stock_exits_order').on(t.serviceOrderId),
])

// ─── 36. ORG STOCK EXIT ITEMS ─────────────────────────────────────────────────

export const orgStockExitItems = pgTable('org_stock_exit_items', {
  id:          uuid('id').primaryKey().defaultRandom(),
  exitId:      uuid('exit_id').notNull().references(() => orgStockExits.id, { onDelete: 'cascade' }),
  productId:   uuid('product_id').notNull().references(() => orgProducts.id),
  produtoNome: text('produto_nome').notNull(),
  quantidade:  numeric('quantidade', { precision: 10, scale: 3 }).notNull(),
  unidade:     text('unidade').notNull().default('un'),
}, (t) => [
  index('idx_stock_exit_items_exit').on(t.exitId),
  index('idx_stock_exit_items_product').on(t.productId),
])

// ─── 38. PROMO LEADS ──────────────────────────────────────────────────────────

export const promoLeads = pgTable('promo_leads', {
  id:        uuid('id').primaryKey().defaultRandom(),
  email:     text('email').notNull().unique(),
  whatsapp:  text('whatsapp'),
  instagram: text('instagram'),
  source:    text('source').notNull().default('promo_page'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_promo_leads_email').on(t.email),
  index('idx_promo_leads_created').on(t.createdAt),
])

// ─── 37. ADMIN ERROR LOGS ─────────────────────────────────────────────────────

export const adminErrorLogs = pgTable('admin_error_logs', {
  id:             uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'set null' }),
  userId:         uuid('user_id'),
  message:        text('message').notNull(),
  stack:          text('stack'),
  componentStack: text('component_stack'),
  errorType:      text('error_type').notNull().default('runtime'),
  severity:       text('severity').notNull().default('error'),
  url:            text('url'),
  userAgent:      text('user_agent'),
  extra:          jsonb('extra'),
  resolved:       boolean('resolved').notNull().default(false),
  resolvedAt:     timestamp('resolved_at', { withTimezone: true }),
  resolutionNote: text('resolution_note'),
  createdAt:      timestamp('created_at', { withTimezone: true }).defaultNow(),
})

// ─── 38. PAGE EVENTS ──────────────────────────────────────────────────────────

export const pageEvents = pgTable('page_events', {
  id:        uuid('id').primaryKey().defaultRandom(),
  page:      text('page').notNull(),
  event:     text('event').notNull(),
  data:      jsonb('data'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
})

// ─── 39. ORG ORDER SEQUENCES ──────────────────────────────────────────────────
// Contador monotonicamente crescente por org para numeração de OS.
// Deleções de OS nunca afetam este contador — o número só sobe, eliminando
// colisões de unique constraint (uq_order_numero_org) após deleção de OS.

export const orgOrderSequences = pgTable('org_order_sequences', {
  organizationId: uuid('organization_id').primaryKey().references(() => organizations.id, { onDelete: 'cascade' }),
  lastNumero:     integer('last_numero').notNull().default(0),
  updatedAt:      timestamp('updated_at', { withTimezone: true }).defaultNow(),
})

// ─── 40. NPS RESPONSES ────────────────────────────────────────────────────────
// Uma resposta por usuário — o pop-up de avaliação não aparece de novo depois
// de responder ou fechar. score fica null quando dismissed = true (só fechou).

export const npsResponses = pgTable('nps_responses', {
  id:             uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'set null' }),
  userId:         uuid('user_id').notNull(),
  score:          integer('score'),
  comment:        text('comment'),
  dismissed:      boolean('dismissed').notNull().default(false),
  createdAt:      timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_nps_responses_user').on(t.userId),
  index('idx_nps_responses_org').on(t.organizationId),
])

// ─── 41. TESTIMONIAL SUBMISSIONS ──────────────────────────────────────────────
// Depoimento enviado pelo usuário para a landing page, pendente de aprovação do
// admin. Ao aprovar, o texto é copiado para o JSON de
// admin_system_settings.testimonials_json (ver app/api/admin/feedback/testimonials/[id]/route.ts).

export const testimonialSubmissions = pgTable('testimonial_submissions', {
  id:             uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'set null' }),
  userId:         uuid('user_id'),
  text:           text('text').notNull(),
  status:         text('status').notNull().default('pending'), // 'pending' | 'approved' | 'rejected'
  reviewedAt:     timestamp('reviewed_at', { withTimezone: true }),
  // Preenchidos só quando não há organizationId (depoimento cadastrado
  // manualmente pelo admin, sem vir do fluxo normal de envio do usuário —
  // ver os 2 depoimentos fixos migrados de app/page.tsx)
  manualName:     text('manual_name'),
  manualInstagram: text('manual_instagram'),
  manualCity:     text('manual_city'),
  manualLogoUrl:  text('manual_logo_url'),
  createdAt:      timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_testimonial_submissions_org').on(t.organizationId),
])

// ─── 42. MANUAL PAYMENTS ──────────────────────────────────────────────────────
// Pagamento de assinatura recebido fora do Asaas (ex: Pix direto pro CNPJ de
// Eduardo + comprovante por WhatsApp, usado enquanto a chave Pix da conta
// Asaas estiver instável — ver admin_error_logs). Criado junto com o upgrade
// manual em PUT /api/admin/organizations/[id]/plan. Sem RLS — dado interno
// do negócio, não de uma organização operando o sistema (mesmo padrão de
// admin_logs/admin_error_logs).

export const manualPayments = pgTable('manual_payments', {
  id:             uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  plan:           text('plan').notNull(),
  cycle:          text('cycle').notNull(), // 'MONTHLY' | 'YEARLY'
  amount:         numeric('amount', { precision: 10, scale: 2 }).notNull(),
  paymentMethod:  text('payment_method').notNull(),
  notes:          text('notes'),
  adminEmail:     text('admin_email'),
  createdAt:      timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (t) => [
  index('idx_manual_payments_org').on(t.organizationId),
])

// ─────────────────────────────────────────────────────────────────────────────
// TIPOS INFERIDOS (usar em todo o projeto — não criar interfaces manualmente)
// ─────────────────────────────────────────────────────────────────────────────

export type Organization       = typeof organizations.$inferSelect
export type NewOrganization    = typeof organizations.$inferInsert
export type Profile            = typeof profiles.$inferSelect
export type NewProfile         = typeof profiles.$inferInsert
export type OrgClient          = typeof orgClients.$inferSelect
export type NewOrgClient       = typeof orgClients.$inferInsert
export type OrgService         = typeof orgServices.$inferSelect
export type NewOrgService      = typeof orgServices.$inferInsert
export type OrgServiceOrder    = typeof orgServiceOrders.$inferSelect
export type NewOrgServiceOrder = typeof orgServiceOrders.$inferInsert
export type OrgServiceOrderItem    = typeof orgServiceOrderItems.$inferSelect
export type OrgServiceOrderEmbalagem = typeof orgServiceOrderEmbalagens.$inferSelect
export type OrgFinancialCategory   = typeof orgFinancialCategories.$inferSelect
export type OrgPaymentMethod       = typeof orgPaymentMethods.$inferSelect
export type OrgSupplier            = typeof orgSuppliers.$inferSelect
export type AdminErrorLog          = typeof adminErrorLogs.$inferSelect
export type NewAdminErrorLog       = typeof adminErrorLogs.$inferInsert
export type OrgReceivable          = typeof orgReceivables.$inferSelect
export type NewOrgReceivable       = typeof orgReceivables.$inferInsert
export type OrgPayable             = typeof orgPayables.$inferSelect
export type NewOrgPayable          = typeof orgPayables.$inferInsert
export type OrgTransaction         = typeof orgTransactions.$inferSelect
export type NewOrgTransaction      = typeof orgTransactions.$inferInsert
export type OrgCashier             = typeof orgCashiers.$inferSelect
export type OrgCashierSession      = typeof orgCashierSessions.$inferSelect
export type OrgCashierMovement     = typeof orgCashierMovements.$inferSelect
export type OrgProductCategory     = typeof orgProductCategories.$inferSelect
export type NewOrgProductCategory  = typeof orgProductCategories.$inferInsert
export type OrgProduct             = typeof orgProducts.$inferSelect
export type NewOrgProduct          = typeof orgProducts.$inferInsert
export type OrgStockEntry          = typeof orgStockEntries.$inferSelect
export type OrgStockExit           = typeof orgStockExits.$inferSelect
export type NewOrgStockExit        = typeof orgStockExits.$inferInsert
export type OrgStockExitItem       = typeof orgStockExitItems.$inferSelect
export type NewOrgStockExitItem    = typeof orgStockExitItems.$inferInsert
export type Plan                   = typeof plans.$inferSelect
export type AdminLog               = typeof adminLogs.$inferSelect
export type Coupon                 = typeof coupons.$inferSelect
export type PromoLead              = typeof promoLeads.$inferSelect
