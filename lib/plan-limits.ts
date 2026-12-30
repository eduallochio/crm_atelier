import { db } from '@/lib/db'
import { adminSystemSettings, organizations } from '@/lib/db/schema'
import { eq, inArray } from 'drizzle-orm'

// CNPJs com licença vitalícia — referência histórica apenas. NUNCA remover estes
// valores (política do projeto — ver CLAUDE.md), mas também nunca usá-los para
// conceder a licença automaticamente: organizations.cnpj é um campo editável
// pelo próprio usuário, então usá-lo como prova de identidade permite que
// qualquer organização se auto-conceda a licença vitalícia (bug de segurança
// corrigido — ver auditoria de 2026-11-03). As duas organizações legítimas já
// têm lifetimeLicense = true setado diretamente no banco.
const LIFETIME_CNPJS = new Set([
  '33065719000160', // empresa 1 — desenvolvimento
  '27791182000112', // empresa 2 — parceiro
])

// Organizações Free com exceção pontual só para o módulo Caixa (não
// Financeiro/Estoque) — pedido direto do Eduardo para casos específicos,
// sem conceder lifetimeLicense (que libera Pro+ inteiro). IDs fixos
// (organizations.id), nunca CNPJ: mesmo cuidado de segurança do
// LIFETIME_CNPJS acima (CNPJ é editável pelo próprio usuário).
const FREE_CASHIER_EXCEPTIONS = new Set([
  'b2745811-2b93-4dc7-a42e-3781efd6f070', // Ateliê da ViVi
])

export interface PlanLimits {
  max_clients_free:  number
  max_services_free: number
  max_orders_free:   number
  max_users_free:    number
  max_clients_pro:   number
  max_services_pro:  number
  max_orders_pro:    number
  max_users_pro:     number
}

const DEFAULTS: PlanLimits = {
  max_clients_free:  50,
  max_services_free: 20,
  max_orders_free:   100,
  max_users_free:    2,
  max_clients_pro:   999999, // ilimitado
  max_services_pro:  999999,
  max_orders_pro:    999999,
  max_users_pro:     3,
}

let cached: { limits: PlanLimits; at: number } | null = null
const CACHE_TTL_MS = 60_000

export async function getPlanLimits(): Promise<PlanLimits> {
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.limits

  try {
    const rows = await db
      .select({ key: adminSystemSettings.key, value: adminSystemSettings.value })
      .from(adminSystemSettings)
      .where(
        inArray(adminSystemSettings.key, [
          'max_clients_free',
          'max_services_free',
          'max_orders_free',
          'max_users_free',
          'max_clients_pro',
          'max_services_pro',
          'max_orders_pro',
          'max_users_pro',
        ])
      )

    const limits: PlanLimits = { ...DEFAULTS }
    for (const row of rows) {
      const val = parseInt(row.value)
      if (!isNaN(val) && val > 0) {
        limits[row.key as keyof PlanLimits] = val
      }
    }

    cached = { limits, at: Date.now() }
    return limits
  } catch {
    return DEFAULTS
  }
}

/**
 * Verifica se uma organização tem licença vitalícia.
 * Checa exclusivamente o campo lifetimeLicense (setado manualmente no banco
 * por um admin) — nunca o CNPJ da organização, que é um campo editável pelo
 * próprio usuário e não pode ser usado como prova de identidade.
 * Licenças vitalícias têm acesso enterprise ilimitado sem mensalidade.
 */
export async function hasLifetimeLicense(organizationId: string): Promise<boolean> {
  try {
    const [org] = await db
      .select({ lifetimeLicense: organizations.lifetimeLicense })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1)

    return org?.lifetimeLicense ?? false
  } catch {
    return false
  }
}

/**
 * Embalagem, Horário de Retirada e Taxa de Urgência são exclusivas Pro/Enterprise.
 * Único lugar que define "org é Free" para esse gate — usado nas rotas de
 * settings/system, settings/orders e orders/[id]/taxa-urgencia, para a regra
 * de negócio não divergir entre elas se o critério de plano mudar no futuro.
 */
export async function isFreePlanForFeatureGate(organizationId: string): Promise<boolean> {
  const [org] = await db
    .select({ plan: organizations.plan })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .limit(1)
  if (org?.plan !== 'free') return false
  return !(await hasLifetimeLicense(organizationId))
}

/** Retorna uma resposta de erro 403 padronizada para limite atingido. */
export function limitExceededResponse(resource: string, limit: number) {
  return {
    error: `Limite do plano Free atingido: máximo de ${limit} ${resource}. Faça upgrade para o plano Pro para continuar.`,
  }
}

// Cache em memória por organização, mesmo TTL de getPlanLimits() — requireProPlan
// agora é chamado em ~22 rotas por request, então sem cache cada uma pagaria
// um round-trip extra contra o pooler do Supabase (recurso limitado sob carga
// serverless, conforme CLAUDE.md). Só persiste entre requests na mesma
// instância de função (Fluid Compute reaproveita instâncias), não é global.
const proPlanCache = new Map<string, { eligible: boolean; at: number }>()
const PRO_PLAN_CACHE_TTL_MS = 60_000
const PRO_PLAN_CACHE_MAX_SIZE = 500

/**
 * Bloqueia acesso de organizações no plano Free a módulos exclusivos do Pro+
 * (financeiro, caixa, estoque). Lança 'FORBIDDEN' — mesmo padrão já usado nas
 * rotas de estoque — para o catch de cada rota converter em 403.
 */
export async function requireProPlan(organizationId: string): Promise<void> {
  const hit = proPlanCache.get(organizationId)
  if (hit && Date.now() - hit.at < PRO_PLAN_CACHE_TTL_MS) {
    if (!hit.eligible) throw new Error('FORBIDDEN')
    return
  }

  const [org] = await db
    .select({ plan: organizations.plan, lifetimeLicense: organizations.lifetimeLicense })
    .from(organizations)
    .where(eq(organizations.id, organizationId))

  // Organização inexistente/ilegível deve negar acesso (fail-closed), não
  // conceder — sem este guard, `org` undefined faria a condição abaixo
  // avaliar false e a função retornaria normalmente, liberando acesso Pro
  // para um organizationId órfão ou uma linha que não pôde ser lida
  const eligible = !!org && (org.plan !== 'free' || !!org.lifetimeLicense)

  // Limite de tamanho simples — evita crescimento ilimitado do Map numa
  // instância de função de vida longa; não precisa ser LRU sofisticado,
  // só impedir memory leak em cenários extremos
  if (proPlanCache.size >= PRO_PLAN_CACHE_MAX_SIZE) proPlanCache.clear()
  proPlanCache.set(organizationId, { eligible, at: Date.now() })

  if (!eligible) {
    throw new Error('FORBIDDEN')
  }
}

/**
 * Mesma regra de requireProPlan, mas abre uma exceção pontual (ver
 * FREE_CASHIER_EXCEPTIONS) para organizações Free que podem usar só o
 * Caixa sem ter o Pro+. Usar apenas nas rotas de cashiers* — Financeiro e
 * Estoque continuam exclusivos de requireProPlan sem exceção.
 */
export async function requireCashierAccess(organizationId: string): Promise<void> {
  if (FREE_CASHIER_EXCEPTIONS.has(organizationId)) return
  await requireProPlan(organizationId)
}

/**
 * Versão síncrona e só para decidir UI (mostrar/esconder o card de Caixa no
 * dashboard) — não substitui requireCashierAccess como guarda de segurança
 * nas rotas de API, que é quem de fato bloqueia o acesso.
 */
export function canUseCashier(organizationId: string, plan: string): boolean {
  return plan !== 'free' || FREE_CASHIER_EXCEPTIONS.has(organizationId)
}
