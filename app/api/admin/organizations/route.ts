import { NextResponse } from 'next/server'
import { requireMasterFast } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { organizations, profiles, plans } from '@/lib/db/schema'
import { eq, sql as drizzleSql } from 'drizzle-orm'
import { logServerError } from '@/lib/log-error'
import { createClient as createServiceClient } from '@supabase/supabase-js'

export async function GET() {
  try {
    await requireMasterFast()

    // Preços reais da tabela plans
    const planRows = await db
      .select({ slug: plans.slug, price: plans.price })
      .from(plans)
      .where(eq(plans.isActive, true))

    const planPrices: Record<string, number> = { free: 0, pro: 0 }
    for (const p of planRows) {
      planPrices[p.slug] = parseFloat(p.price) || 0
    }

    // Contagens de usuários/clientes/OS via JOIN + GROUP BY, padrão já
    // existente antes desta mudança (evita N+1 correlated subqueries) — se
    // o volume de clientes/OS por organização crescer muito, o mesmo risco
    // de produto cartesiano descrito abaixo passa a valer pra esses 3 JOINs
    // também, e a mesma solução (subquery correlacionada) deve ser aplicada.
    // transactionsCount/cashierSessionsCount usam subquery correlacionada em
    // vez de mais 2 LEFT JOIN na mesma query: testado direto em produção, 5
    // LEFT JOINs sem filtro multiplicavam linhas o bastante para estourar o
    // espaço de disco temporário do Postgres ("No space left on device" em
    // pgsql_tmp) antes de chegar ao GROUP BY. Subquery correlacionada evita
    // esse produto cartesiano por completo — mesmo padrão já usado em
    // lib/campaigns/reengagement.ts e low-usage.ts por essa mesma razão.
    const rawResult = await db.execute(drizzleSql`
      SELECT
        o.id,
        o.name,
        o.plan,
        o.state                AS "uf",
        o.subscription_status AS "subscriptionStatus",
        o.created_at          AS "createdAt",
        COUNT(DISTINCT p.id)::int  AS "usersCount",
        COUNT(DISTINCT c.id)::int  AS "clientsCount",
        COUNT(DISTINCT so.id)::int AS "ordersCount",
        -- Último acesso real à plataforma (requireAuth(), não atividade de
        -- negócio) — o mais recente entre todos os usuários da organização.
        MAX(p.last_seen_at) AS "lastSeenAt",
        (SELECT count(*) FROM org_transactions t      WHERE t.organization_id  = o.id)::int AS "transactionsCount",
        (SELECT count(*) FROM org_cashier_sessions cs WHERE cs.organization_id = o.id)::int AS "cashierSessionsCount",
        (SELECT count(*) FROM org_service_orders WHERE organization_id = o.id AND status = 'concluido')::int AS "ordersConcludedCount",
        (SELECT count(*) FROM org_service_orders WHERE organization_id = o.id AND status = 'cancelado')::int  AS "ordersCancelledCount",
        -- Ticket médio = média de valor_total das OS, excluindo canceladas
        -- (mesmo motivo da taxa de conclusão: cancelada não reflete venda
        -- real). NULL quando não há nenhuma OS elegível.
        (SELECT avg(valor_total) FROM org_service_orders WHERE organization_id = o.id AND status != 'cancelado') AS "avgOrderValue",
        -- Estoque é Pro+, então não entra no usage_level (misturaria com
        -- Free, que nunca teria esse sinal) — só informativo. products_count
        -- = cadastro de produto; stock_entries_count = movimentação real
        -- (entrada de nota/compra), sinal mais forte que só cadastrar.
        (SELECT count(*) FROM org_products      WHERE organization_id = o.id)::int AS "productsCount",
        (SELECT count(*) FROM org_stock_entries WHERE organization_id = o.id)::int AS "stockEntriesCount",
        -- Última atividade real (OS, pagamento ou caixa) — mesmo padrão de
        -- greatest() + subquery correlacionada já usado em low-usage.ts.
        -- coalesce(..., '1970-01-01') em cada termo é obrigatório: GREATEST()
        -- retorna NULL se QUALQUER argumento for NULL, então sem isso uma org
        -- com OS mas sem transação (comum) perderia a data por inteiro.
        -- NULLIF volta a NULL só quando os 4 termos empatam em 1970 (nenhuma
        -- atividade de fato).
        NULLIF(
          GREATEST(
            COALESCE((SELECT max(data_abertura)  FROM org_service_orders WHERE organization_id = o.id), '1970-01-01'),
            COALESCE((SELECT max(data_conclusao) FROM org_service_orders WHERE organization_id = o.id), '1970-01-01'),
            COALESCE((SELECT max(data_transacao) FROM org_transactions   WHERE organization_id = o.id), '1970-01-01'),
            COALESCE((SELECT max(data_abertura)  FROM org_cashier_sessions WHERE organization_id = o.id), '1970-01-01')
          ),
          '1970-01-01'
        ) AS "lastActivityAt",
        -- Primeira atividade real (mesmos 3 sinais do usage_level: OS,
        -- pagamento ou caixa) — usa data_abertura da OS, não data_conclusao,
        -- já que o que marca "começou a operar" é a criação, não a conclusão.
        -- LEAST() é o espelho do GREATEST() acima: aqui o fallback precisa
        -- ser uma data FUTURA ('9999-12-31'), não passada, senão o próprio
        -- fallback sempre "ganharia" do LEAST() por ser o menor valor.
        NULLIF(
          LEAST(
            COALESCE((SELECT min(data_abertura)  FROM org_service_orders WHERE organization_id = o.id), '9999-12-31'),
            COALESCE((SELECT min(data_transacao) FROM org_transactions   WHERE organization_id = o.id), '9999-12-31'),
            COALESCE((SELECT min(data_abertura)  FROM org_cashier_sessions WHERE organization_id = o.id), '9999-12-31')
          ),
          '9999-12-31'
        ) AS "firstActivityAt"
      FROM organizations o
      LEFT JOIN profiles             p  ON p.organization_id  = o.id
      LEFT JOIN org_clients          c  ON c.organization_id  = o.id
      LEFT JOIN org_service_orders   so ON so.organization_id = o.id
      GROUP BY o.id, o.name, o.plan, o.state, o.subscription_status, o.created_at
      ORDER BY o.created_at DESC
    `)
    const rows: any[] = Array.isArray(rawResult) ? rawResult : (rawResult as any).rows ?? []

    const result = rows.map((row) => {
      const clientsCount = Number(row.clientsCount ?? 0)
      const ordersCount = Number(row.ordersCount ?? 0)
      const transactionsCount = Number(row.transactionsCount ?? 0)
      const cashierSessionsCount = Number(row.cashierSessionsCount ?? 0)

      // "Em uso" = pelo menos um sinal de operação real (OS, pagamento ou
      // caixa) — "só cadastro" é quem cadastrou cliente mas nunca operou de
      // fato; "sem atividade" nem isso. São problemas diferentes (abandono
      // total vs. fricção em usar de verdade), por isso 3 estados em vez de
      // um booleano. usersCount não entra aqui: o trigger de signup sempre
      // cria 1 profile, então seria sempre >0 e não distinguiria nada
      // (mesma razão de orgServices ficar de fora — o mesmo trigger semeia
      // 6 serviços padrão em toda organização nova, ver comentário em
      // lib/campaigns/reengagement.ts).
      const hasRealActivity = ordersCount > 0 || transactionsCount > 0 || cashierSessionsCount > 0
      const usageLevel = hasRealActivity ? 'active' : clientsCount > 0 ? 'setup_only' : 'no_activity'

      // Dias desde a última atividade real — null quando nunca houve
      // nenhuma (usageLevel já cobre esse caso). Serve pra distinguir quem
      // parou de usar recentemente de quem parou há meses, coisa que o
      // usage_level (foto do momento) não mostra.
      const daysSinceLastActivity = row.lastActivityAt
        ? Math.max(0, Math.floor((Date.now() - new Date(row.lastActivityAt).getTime()) / (1000 * 60 * 60 * 24)))
        : null

      // Taxa de conclusão = concluídas / (total - canceladas). Cancelada é
      // um desfecho válido (cliente desistiu), não "travada no funil" —
      // contá-la no denominador penalizaria quem cancela corretamente.
      // null (em vez de 0%) quando não há nenhuma OS elegível, pra UI não
      // mostrar "0%" como se fosse baixo desempenho.
      const ordersConcludedCount = Number(row.ordersConcludedCount ?? 0)
      const ordersCancelledCount = Number(row.ordersCancelledCount ?? 0)
      const ordersEligibleCount = Math.max(0, ordersCount - ordersCancelledCount)
      const completionRate = ordersEligibleCount > 0 ? ordersConcludedCount / ordersEligibleCount : null

      // avg() do Postgres sobre numeric retorna string via Drizzle, igual
      // qualquer outro campo numeric — Number() obrigatório (CLAUDE.md).
      const avgOrderValue = row.avgOrderValue !== null ? Number(row.avgOrderValue) : null

      const productsCount = Number(row.productsCount ?? 0)
      const stockEntriesCount = Number(row.stockEntriesCount ?? 0)

      // Time-to-activation: dias entre o cadastro da organização e a
      // primeira atividade real. null quando nunca houve nenhuma — igual
      // aos outros campos de atividade, usageLevel já cobre esse caso.
      // Math.max(0, ...) pela mesma razão das outras colunas de dias: a
      // primeira atividade pode ter sido registrada minutos antes do
      // created_at por imprecisão de relógio entre tabelas.
      const timeToActivationDays = row.firstActivityAt
        ? Math.max(0, Math.floor((new Date(row.firstActivityAt).getTime() - new Date(row.createdAt).getTime()) / (1000 * 60 * 60 * 24)))
        : null

      return {
        id:                        row.id,
        name:                      row.name,
        plan:                      row.plan,
        uf:                        row.uf ?? null,
        state:                     (row.subscriptionStatus === 'inactive' ? 'active' : row.subscriptionStatus) ?? 'active',
        created_at:                row.createdAt,
        users_count:               Number(row.usersCount ?? 0),
        clients_count:             clientsCount,
        orders_count:              ordersCount,
        usage_level:               usageLevel,
        last_seen_at:              row.lastSeenAt,
        last_activity_at:          row.lastActivityAt,
        days_since_last_activity:  daysSinceLastActivity,
        completion_rate:           completionRate,
        avg_order_value:           avgOrderValue,
        products_count:            productsCount,
        stock_entries_count:       stockEntriesCount,
        time_to_activation_days:   timeToActivationDays,
        mrr:                       planPrices[row.plan] ?? 0,
      }
    })

    return NextResponse.json(result)
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED' || (error as Error).message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    logServerError('[GET /api/admin/organizations]', error); console.error('[GET /api/admin/organizations]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  let organizationId: string | undefined
  try {
    await requireMasterFast()

    const body = await request.json()
    const { name, email, password, plan = 'free', phone, cnpj } = body

    if (!name || !email || !password) {
      return NextResponse.json({ error: 'Nome, email e senha são obrigatórios' }, { status: 400 })
    }

    const adminSupabase = createServiceClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    )

    // 1. Cria o usuário no Supabase Auth
    // O trigger handle_new_user cria automaticamente: organization + profile + usage_metrics + customization_settings
    // user_metadata.full_name é usado pelo trigger como nome da organização
    const { data: authData, error: authError } = await adminSupabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: name },
    })

    if (authError || !authData.user) {
      const msg = authError?.message ?? ''
      const friendly = msg.includes('already registered') || msg.includes('already been registered')
        ? 'Este email já está cadastrado no sistema.'
        : msg.includes('invalid') || msg.includes('Invalid')
          ? 'Email inválido.'
          : msg.includes('weak') || msg.includes('password')
            ? 'Senha muito fraca. Use no mínimo 6 caracteres.'
            : 'Erro ao criar usuário. Tente novamente.'
      return NextResponse.json({ error: friendly }, { status: 400 })
    }

    const userId = authData.user.id

    // 2. Aguarda trigger processar (pequena margem) e busca a org criada pelo trigger via profile
    await new Promise(resolve => setTimeout(resolve, 800))

    const [profile] = await db
      .select({ organizationId: profiles.organizationId })
      .from(profiles)
      .where(eq(profiles.id, userId))
      .limit(1)

    if (!profile) {
      // Trigger não rodou — limpa o usuário e retorna erro
      await adminSupabase.auth.admin.deleteUser(userId)
      return NextResponse.json({ error: 'Trigger de criação de organização não executou. Tente novamente.' }, { status: 500 })
    }

    const orgId = profile.organizationId
    organizationId = orgId

    // 3. Atualiza a org com os dados extras fornecidos no formulário
    await db
      .update(organizations)
      .set({
        name,
        plan,
        phone:    phone || null,
        cnpj:     cnpj  || null,
        updatedAt: new Date(),
      })
      .where(eq(organizations.id, orgId))

    return NextResponse.json({ id: orgId }, { status: 201 })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED' || (error as Error).message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    logServerError('[POST /api/admin/organizations]', error, undefined, organizationId)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
