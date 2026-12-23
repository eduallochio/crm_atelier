import { db } from '@/lib/db'
import { organizations, orgClients, orgServiceOrders, profiles, campaignSends } from '@/lib/db/schema'
import { sql, inArray, eq, and, gte, lte } from 'drizzle-orm'
import { listAllUsers } from '@/lib/supabase/list-all-users'
import { SupabaseClient } from '@supabase/supabase-js'
import { CampaignCandidate } from './types'

export const CAMPAIGN_KEY = 'activation-nudge'

// Ponte entre o boas-vindas (dia 0, disparado no signup) e o reengajamento
// (sem corte de dias, pega quem nunca usou independente de há quanto tempo).
// Candidata: zero clientes E zero ordens — igual ao reengajamento — mas só
// quem está na janela de 3 a 7 dias desde o cadastro. Depois dos 7 dias essa
// mesma organização passa a ser candidata do reengajamento, não mais desta.
export async function findActivationNudgeCandidates(supabase: SupabaseClient): Promise<CampaignCandidate[]> {
  const now = new Date()
  const windowStart = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
  const windowEnd = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000)

  const orgs = await db
    .select({
      id:                      organizations.id,
      name:                    organizations.name,
      plan:                    organizations.plan,
      createdAt:               organizations.createdAt,
      firstPaymentConfirmedAt: organizations.firstPaymentConfirmedAt,
      marketingOptOut:         organizations.marketingOptOut,
      // organizations.id precisa vir qualificado ("organizations"."id") em
      // toda subquery sql`` abaixo — ver comentário detalhado em
      // lib/campaigns/reengagement.ts (bug do Drizzle renderizando a
      // referência sem o prefixo da tabela, resolvido de forma inconsistente
      // dentro do escopo de cada subquery).
      clientes:                sql<number>`(select count(*) from ${orgClients} where ${orgClients.organizationId} = ${sql.raw('"organizations"."id"')})`,
      ordens:                  sql<number>`(select count(*) from ${orgServiceOrders} where ${orgServiceOrders.organizationId} = ${sql.raw('"organizations"."id"')})`,
      lastCampaignSentAt:      sql<string | null>`(select max(${campaignSends.sentAt}) from ${campaignSends} where ${campaignSends.organizationId} = ${sql.raw('"organizations"."id"')} and ${campaignSends.campaign} = ${CAMPAIGN_KEY})`,
    })
    .from(organizations)
    .where(and(gte(organizations.createdAt, windowStart), lte(organizations.createdAt, windowEnd)))

  if (orgs.length === 0) return []

  const orgIds = orgs.map((o) => o.id)
  const owners = await db
    .select({ id: profiles.id, organizationId: profiles.organizationId, fullName: profiles.fullName })
    .from(profiles)
    .where(and(inArray(profiles.organizationId, orgIds), eq(profiles.isOwner, true)))

  const users = await listAllUsers(supabase)
  const emailMap: Record<string, string> = {}
  for (const u of users) emailMap[u.id] = u.email ?? ''

  return orgs.map((org) => {
    const owner = owners.find((p) => p.organizationId === org.id)
    const isCandidate = Number(org.clientes) === 0 && Number(org.ordens) === 0 && !org.marketingOptOut
    return {
      organization_id: org.id,
      organization_name: org.name,
      plan: org.plan,
      created_at: org.createdAt!.toISOString(),
      owner_id: owner?.id ?? null,
      owner_name: owner?.fullName ?? null,
      owner_email: owner ? emailMap[owner.id] ?? null : null,
      ever_paid: org.firstPaymentConfirmedAt !== null,
      last_campaign_sent_at: org.lastCampaignSentAt,
      is_candidate: isCandidate,
      marketing_opt_out: org.marketingOptOut,
    }
  }).filter((r) => r.owner_email)
}
