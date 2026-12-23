import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { profiles, campaignSends, campaignRuns } from '@/lib/db/schema'
import { inArray, eq, and } from 'drizzle-orm'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { logServerError } from '@/lib/log-error'
import { validateCronSecret } from '@/lib/cron-auth'
import { CAMPAIGN_TYPES } from '@/lib/campaigns/registry'
import { canResend } from '@/lib/campaigns/send-helpers'
import { listAllUsers } from '@/lib/supabase/list-all-users'

function getSupabase() {
  return createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )
}

// Tipos de campanha automatizados por este cron — mesma lógica de critério
// e envio da rota manual em app/api/admin/campaigns/[type]/route.ts (que
// continua existindo, para reenvio avulso ou revisão antes de disparar).
// 'bonus-ending' e 'product-news' ficam de fora de propósito: o primeiro é
// avisos de cobrança perto de vencer (melhor revisado à mão por enquanto) e
// o segundo exige conteúdo preenchido na tela a cada disparo.
const AUTOMATED_CAMPAIGN_TYPES = ['activation-nudge', 'reengagement', 'low-usage'] as const

// GET — chamado pelo Vercel Cron (diário). Para cada tipo automatizado,
// busca candidatas, filtra quem não tem opt-out e respeita o intervalo
// mínimo de reenvio (14 dias — ver lib/campaigns/send-helpers.ts), e envia.
export async function GET(request: Request) {
  try {
    if (!process.env.CRON_SECRET) {
      logServerError('[cron/send-retention-campaigns]', new Error('CRON_SECRET não configurado'))
      return NextResponse.json({ error: 'CRON_SECRET não configurado' }, { status: 500 })
    }
    if (!validateCronSecret(request.headers.get('authorization'))) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }

    const supabase = getSupabase()
    const summary: Record<string, { sent: number; skipped: number }> = {}

    // Listado 1x fora do loop — os 3 tipos processados nesta mesma execução
    // compartilham a mesma listagem de usuários do Supabase Auth, evitando
    // 3 chamadas idênticas (diferente da rota manual, que processa 1 tipo
    // por request e por isso não precisa compartilhar)
    const users = await listAllUsers(supabase)
    const emailMap: Record<string, string> = {}
    for (const u of users) emailMap[u.id] = u.email ?? ''

    for (const type of AUTOMATED_CAMPAIGN_TYPES) {
      const config = CAMPAIGN_TYPES[type]
      try {
        const candidates = await config.findCandidates(supabase)
        const toSend = candidates.filter(
          (c) => c.is_candidate && !c.marketing_opt_out && canResend(c.last_campaign_sent_at)
        )

        if (toSend.length === 0) {
          summary[type] = { sent: 0, skipped: 0 }
          continue
        }

        const orgIds = toSend.map((c) => c.organization_id)
        const owners = await db
          .select({ id: profiles.id, organizationId: profiles.organizationId, fullName: profiles.fullName })
          .from(profiles)
          .where(and(inArray(profiles.organizationId, orgIds), eq(profiles.isOwner, true)))

        const candidateById = new Map(toSend.map((c) => [c.organization_id, c]))

        const [run] = await db.insert(campaignRuns).values({ campaign: type }).returning({ id: campaignRuns.id })

        let sent = 0
        let skipped = 0
        for (const owner of owners) {
          const candidate = candidateById.get(owner.organizationId)
          const email = emailMap[owner.id]
          // candidate ausente não deveria acontecer (owners vem de uma
          // query filtrada por orgIds, que vem de toSend) mas candidateById
          // é a fonte de verdade que sendEmail() precisa — sem esse guard,
          // um owner órfão quebraria o loop inteiro em candidate!.organization_id
          if (!email || !candidate) {
            skipped++
            continue
          }
          try {
            const { id: resendEmailId } = await config.sendEmail({
              to: email,
              nome: owner.fullName ?? 'por aí',
              candidate,
            })
            sent++
            try {
              await db.insert(campaignSends).values({
                organizationId: owner.organizationId,
                campaign: type,
                runId: run.id,
                resendEmailId,
              })
            } catch (err) {
              logServerError(`[cron/send-retention-campaigns] registrar envio (${type})`, err, { organizationId: owner.organizationId })
            }
          } catch (err) {
            skipped++
            logServerError(`[cron/send-retention-campaigns] enviar email (${type})`, err, { organizationId: owner.organizationId })
          }
        }
        // orgIds sem nenhum profile is_owner=true (dado inconsistente) nunca
        // entram no loop acima — contam como skipped também, mesmo padrão já
        // usado em app/api/admin/campaigns/[type]/route.ts
        skipped += orgIds.length - owners.length

        await db.update(campaignRuns).set({ sentCount: sent, skippedCount: skipped }).where(eq(campaignRuns.id, run.id))
        summary[type] = { sent, skipped }
      } catch (err) {
        logServerError(`[cron/send-retention-campaigns] processar tipo ${type}`, err)
        summary[type] = { sent: 0, skipped: 0 }
      }
    }

    return NextResponse.json({ summary })
  } catch (error) {
    logServerError('[GET /api/cron/send-retention-campaigns]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
