'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import { Cake, Check, CircleDashed, Lock, LockOpen, Package, Plus, Scissors, UserPlus, UserX, Wallet } from 'lucide-react'
import { ClientDialog } from '@/components/forms/client-dialog'
import { ServiceOrderDialog } from '@/components/forms/service-order-dialog'
import { ServiceDialog } from '@/components/forms/service-dialog'
import { GlobalSearch } from '@/components/dashboard/global-search'
import { HelpSectionLink } from '@/components/layouts/help-section-link'
import { DeliveryBoard, DELIVERY_CSS } from '@/components/dashboard/delivery-board'
import { RevenueGoal, REVENUE_CSS } from '@/components/dashboard/revenue-goal'
import { ReadyOrders, READY_CSS } from '@/components/dashboard/ready-orders'
import { SubscriptionCard, SUBSCRIPTION_CSS } from '@/components/dashboard/subscription-card'
import { MASTER_DETAIL_CSS } from '@/components/dashboard/master-detail-css'
import { formatBRL } from '@/components/dashboard/client-utils'
import { isOpen, daysToDeadline, isToReceive } from '@/components/dashboard/order-utils'
import { FIN_CSS, timeOf, todayISO } from '@/components/financeiro/finance-ui'
import { sessionTotals } from '@/components/financeiro/cash-drawer'
import { usePlanUsage } from '@/hooks/use-plan-usage'
import { useServiceOrders } from '@/hooks/use-service-orders'
import { useClients } from '@/hooks/use-clients'
import { useNpsStatus, useSubmitNps } from '@/hooks/use-nps'
import { useCashierMovements, useCashierSessions, useCloseCashier } from '@/hooks/use-cashier'
import { OpenCashierDialog } from '@/components/financeiro/open-cashier-dialog'
import { CloseCashierDialog } from '@/components/financeiro/close-cashier-dialog'
import { useProducts } from '@/hooks/use-inventory'
import { isLow } from '@/components/inventory/stock-ui'
import type { Activity } from '@/components/dashboard/recent-activity'
import type { Client } from '@/lib/validations/client'

const DIAS = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado']
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

/** dias até o próximo aniversário (0 = hoje), ou null */
function daysToBirthday(c: Client, now = new Date()) {
  const m = c.data_nascimento ? /^\d{4}-(\d{2})-(\d{2})/.exec(c.data_nascimento) : null
  if (!m) return null
  const t = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  let b = new Date(now.getFullYear(), Number(m[1]) - 1, Number(m[2]))
  if (b < t) b = new Date(now.getFullYear() + 1, Number(m[1]) - 1, Number(m[2]))
  return Math.round((b.getTime() - t.getTime()) / 86_400_000)
}

/** Bancada do dia: entregas por prazo em cima, as prontas para entregar, faturamento e meta, caixa, lembretes e o que já aconteceu hoje */
export default function DashboardPage() {
  const [clientOpen, setClientOpen] = useState(false)
  const [orderOpen, setOrderOpen] = useState(false)
  const [serviceOpen, setServiceOpen] = useState(false)

  const { data: me } = useQuery({ queryKey: ['me'], queryFn: async () => { const r = await fetch('/api/me'); return r.ok ? r.json() : null } })
  const canSeeOrders = !me || me.isOwner || me.isMaster || me.permissions?.ordens_servico === true
  const canSeeServices = !me || me.isOwner || me.isMaster || me.permissions?.servicos === true
  const canSeeFinance = !me || me.isOwner || me.isMaster || me.permissions?.financeiro === true
  const canSeeStock = !me || me.isOwner || me.isMaster || me.permissions?.estoque === true
  const { data: stats, isLoading: statsLoading } = useQuery({
    queryKey: ['dashboard-stats'],
    queryFn: async () => { const r = await fetch('/api/dashboard/stats'); return r.ok ? r.json() : null },
    staleTime: 2 * 60 * 1000,
    refetchInterval: 2 * 60 * 1000,
  })
  const { data: orders = [], isLoading: ordersLoading } = useServiceOrders({ enabled: canSeeOrders })
  const { data: clients = [] } = useClients()
  const { data: services = [] } = useQuery({
    queryKey: ['services'],
    queryFn: async () => { const r = await fetch('/api/services'); return r.ok ? r.json() : [] },
    enabled: canSeeServices,
  })

  // Calculado só após montar no cliente — ler a hora durante o render (SSR)
  // diverge do cliente se cruzar meia-noite ou hora, causando hydration mismatch (#418)
  const [now, setNow] = useState<Date | null>(null)
  useEffect(() => { setNow(new Date()) }, [])

  const first = (me?.name as string | undefined)?.split(' ')[0]
  const greeting = now
    ? `${now.getHours() < 12 ? 'Bom dia' : now.getHours() < 18 ? 'Boa tarde' : 'Boa noite'}${first ? `, ${first}` : ''}.`
    : `Olá${first ? `, ${first}` : ''}.`
  const dateStr = now ? `${DIAS[now.getDay()]}, ${now.getDate()} de ${MESES[now.getMonth()]}` : ''

  const open = orders.filter(isOpen)
  const todayCount = open.filter((o) => daysToDeadline(o) === 0).length
  const lateCount = open.filter((o) => (daysToDeadline(o) ?? 0) < 0).length
  const recOverdue = Number(stats?.financial_health?.receivables_overdue) || 0
  const isPro = me?.plan === 'pro' || me?.plan === 'enterprise'
  const subscriptionNextDueDate: string | null = me?.subscriptionNextDueDate ?? null
  const { data: planUsage } = usePlanUsage()

  return (
    <div>
      <style>{MASTER_DETAIL_CSS + FIN_CSS + DELIVERY_CSS + READY_CSS + REVENUE_CSS + SUBSCRIPTION_CSS + HOME_CSS}</style>

      {/* ── abertura ── */}
      <header className="border-b border-border/60 bg-card">
        <div className="flex flex-col gap-4 py-4 pl-16 pr-4 sm:px-6 sm:py-5 lg:flex-row lg:items-end lg:justify-between lg:px-8">
          <div className="min-w-0 pr-28 sm:pr-0 lg:mr-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">{dateStr}</p>
            <h1 className="font-serif-display mt-1 text-[34px] leading-none text-foreground sm:text-[44px]">{greeting}</h1>
            <p className="mt-2 text-[14.5px] leading-relaxed text-foreground/80">
              {!canSeeOrders ? (
                recOverdue > 0 ? (
                  <>Você tem <b className="fin-late font-semibold">{formatBRL(recOverdue)}</b> a receber em atraso.</>
                ) : (
                  <>Nada em atraso no financeiro.</>
                )
              ) : ordersLoading ? 'Carregando o seu dia...' : todayCount + lateCount === 0 && recOverdue === 0 ? (
                <>Dia tranquilo: <b className="font-semibold text-foreground">nenhuma entrega hoje</b> e nada em atraso.</>
              ) : (
                <>Hoje tem <b className="font-semibold text-foreground">{todayCount} {todayCount === 1 ? 'entrega' : 'entregas'}</b>
                  {lateCount > 0 && <>, <b className="fin-late font-semibold">{lateCount} {lateCount === 1 ? 'ordem atrasada' : 'ordens atrasadas'}</b></>}
                  {recOverdue > 0 && <> e <b className="fin-late font-semibold">{formatBRL(recOverdue)}</b> a receber em atraso</>}.</>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:mr-52 lg:mr-56 lg:flex-nowrap">
            <div className="w-full sm:w-60"><GlobalSearch clients={clients} orders={orders} services={services} /></div>
            <HelpSectionLink section="dashboard" />
            <button type="button" className="cli-ghost flex-1 justify-center sm:flex-none" onClick={() => setClientOpen(true)}><UserPlus className="h-4 w-4" aria-hidden="true" />Novo cliente</button>
            {canSeeOrders && (
              <button type="button" className="cli-primary flex-1 justify-center sm:flex-none" style={{ minHeight: 44 }} onClick={() => setOrderOpen(true)}><Plus className="h-4 w-4" aria-hidden="true" />Nova ordem</button>
            )}
          </div>
        </div>
      </header>

      <div className="space-y-4 p-3 sm:p-6 lg:p-8">
        <ActivationChecklist
          hasServices={services.length > 0}
          hasClients={clients.length > 0}
          hasOrders={orders.length > 0}
          onNewService={() => setServiceOpen(true)}
          onNewClient={() => setClientOpen(true)}
          onNewOrder={() => setOrderOpen(true)}
          canSeeServices={canSeeServices}
          canSeeOrders={canSeeOrders}
        />

        {canSeeOrders && (
          <>
            <DeliveryBoard orders={orders} isLoading={ordersLoading} />

            <ReadyOrders orders={orders} isLoading={ordersLoading} />
          </>
        )}

        {canSeeOrders && (
          <RevenueGoal revenue={Number(stats?.monthly_revenue) || 0} prev={Number(stats?.financial_health?.prev_month_revenue) || 0} isLoading={statsLoading} />
        )}

        {isPro && subscriptionNextDueDate && (
          <SubscriptionCard nextDueDate={subscriptionNextDueDate} />
        )}

        {!isPro && planUsage && (
          <ProNudgeCard
            clientsUsed={planUsage.clients_count}
            clientsMax={planUsage.limits.max_clients}
            ordersUsed={planUsage.orders_count}
            ordersMax={planUsage.limits.max_orders}
          />
        )}

        <div className="grid items-start gap-4 lg:grid-cols-[minmax(300px,1fr)_1.4fr]">
          {canSeeFinance && me?.canUseCashier && <CashCard />}
          <Reminders clients={clients} orders={orders} inactive={Number(stats?.inactive_clients_count) || 0}
            plan={stats?.plan} clientsCount={Number(stats?.metrics?.clients_count) || 0}
            undecidedOrders={stats?.undecided_orders ?? []} canSeeStock={canSeeStock} />
        </div>

        <DayLine activities={(stats?.recent_activities ?? []) as Activity[]} isLoading={statsLoading} />
      </div>

      <ClientDialog open={clientOpen} onOpenChange={setClientOpen} />
      <ServiceOrderDialog open={orderOpen} onOpenChange={setOrderOpen} />
      <ServiceDialog open={serviceOpen} onOpenChange={setServiceOpen} />
      <NpsPopup />
    </div>
  )
}

/**
 * Pop-up discreto de avaliação (NPS) — a elegibilidade vem sempre do
 * servidor (conta com 14+ dias de uso real), nunca de localStorage, para
 * que "já respondeu/dispensou" valha em qualquer navegador/dispositivo.
 */
function NpsPopup() {
  const { data: nps } = useNpsStatus()
  const submitNps = useSubmitNps()
  const [score, setScore] = useState<number | null>(null)
  const [comment, setComment] = useState('')

  if (!nps?.eligible) return null

  const dismiss = () => submitNps.mutate({ dismissed: true })
  const send = () => {
    if (score === null) return
    submitNps.mutate({ score, comment: comment.trim() || undefined })
  }

  return (
    <div className="nps-pop" role="dialog" aria-label="Avaliação do sistema">
      <button type="button" className="nps-close" aria-label="Fechar sem avaliar" onClick={dismiss}>×</button>
      <p className="activ-tag">Sua opinião</p>
      <p className="nps-question">De 0 a 10, o quanto você indicaria o Meu Atelier Sistema para outra costureira ou artesã?</p>
      <div className="nps-scale" role="group" aria-label="Nota de 0 a 10">
        {Array.from({ length: 11 }, (_, i) => (
          <button key={i} type="button" className="nps-score" aria-pressed={score === i} onClick={() => setScore(i)}>{i}</button>
        ))}
      </div>
      {score !== null && (
        <>
          <textarea
            className="nps-comment"
            placeholder="Conte mais (opcional)"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            rows={2}
          />
          <button type="button" className="cli-primary nps-send" disabled={submitNps.isPending} onClick={send}>
            {submitNps.isPending ? 'Enviando...' : 'Enviar'}
          </button>
        </>
      )}
    </div>
  )
}

/** o caixa aberto, em linho escuro; sem caixa aberto, um convite para abrir. Abre e fecha aqui mesmo, sem sair do Dashboard */
function CashCard() {
  const { data: sessions = [], isLoading } = useCashierSessions({ status: 'aberto' })
  const s = sessions[0]
  const { data: moves = [] } = useCashierMovements(s?.id)
  const t = sessionTotals(s?.saldo_inicial, moves)
  const closeCashier = useCloseCashier()
  const [opening, setOpening] = useState(false)
  const [closing, setClosing] = useState(false)
  if (isLoading) return <div className="drawer min-h-[180px] animate-pulse" />
  if (!s) {
    return (
      <section aria-label="Caixa" className="drawer flex flex-col justify-between px-5 py-5">
        <div>
          <p className="fin-cap">Caixa</p>
          <p className="fin-num mt-2 text-[30px] text-[#FFF8F0]">Nenhum caixa aberto</p>
          <p className="dr-soft mt-1 text-[13px]">Abra o caixa para registrar o dinheiro que entra e sai hoje.</p>
        </div>
        <button type="button" className="dr-ghost mt-4 self-start" onClick={() => setOpening(true)}>
          <LockOpen className="h-3.5 w-3.5" aria-hidden="true" /> Abrir o caixa
        </button>
        <OpenCashierDialog open={opening} onClose={() => setOpening(false)} />
      </section>
    )
  }
  return (
    <section aria-label="Caixa" className="drawer flex flex-col justify-between px-5 py-5">
      <div>
        <p className="fin-cap">{s.org_cashiers?.nome || 'Caixa'} · aberto {timeOf(s.data_abertura)}</p>
        <p className="fin-num mt-2 text-[40px] text-[#FFF8F0]">{formatBRL(t.gaveta)}</p>
        <p className="dr-soft text-[12.5px]">na gaveta agora</p>
        <dl className="mt-3 grid grid-cols-3 gap-2 text-[11.5px]">
          <div><dt className="dr-soft">Entradas</dt><dd className="dr-in text-[13px] font-semibold tabular-nums">{formatBRL(t.entradas + t.reforcos)}</dd></div>
          <div><dt className="dr-soft">Saídas</dt><dd className="dr-out text-[13px] font-semibold tabular-nums">{formatBRL(t.saidas)}</dd></div>
          <div><dt className="dr-soft">Sangrias</dt><dd className="dr-out text-[13px] font-semibold tabular-nums">{formatBRL(t.sangrias)}</dd></div>
        </dl>
      </div>
      <div className="dr-line mt-4 flex items-center justify-between gap-3 border-t border-dashed pt-3 text-[12.5px]">
        <Link href={`/financeiro/caixa/sessao/${s.id}`} className="dr-link">
          Ver {moves.length} {moves.length === 1 ? 'movimento' : 'movimentos'}
        </Link>
        <button type="button" className="dr-ghost" style={{ minHeight: 36 }} onClick={() => setClosing(true)}>
          <Lock className="h-3.5 w-3.5" aria-hidden="true" /> Fechar caixa
        </button>
      </div>
      {closing && s.id && (
        <CloseCashierDialog
          sessao={{ id: s.id, caixa_id: s.caixa_id, saldo_inicial: Number(s.saldo_inicial) || 0, status: s.status }}
          saldoEsperado={t.gaveta}
          onClose={() => setClosing(false)}
          isLoading={closeCashier.isPending}
          onConfirm={async (data) => {
            try {
              await closeCashier.mutateAsync({ sessaoId: s.id!, ...data })
              setClosing(false)
            } catch { /* o hook já mostra o erro */ }
          }}
        />
      )}
    </section>
  )
}

/** lembretes que pedem uma ação: aniversários, ordens a receber, clientes sumidas, material acabando, pagamentos não decididos */
function Reminders({ clients, orders, inactive, plan, clientsCount, undecidedOrders, canSeeStock }: {
  clients: Client[]; orders: ReturnType<typeof useServiceOrders>['data'] & object; inactive: number; plan?: string; clientsCount: number
  undecidedOrders: { id: string; numero: number; saldo: number }[]
  canSeeStock: boolean
}) {
  const { data: products = [] } = useProducts({ enabled: canSeeStock })
  const bdays = useMemo(() => clients
    .map((c) => ({ c, d: daysToBirthday(c) }))
    .filter((x): x is { c: Client; d: number } => x.d !== null && x.d <= 7)
    .sort((a, b) => a.d - b.d), [clients])
  const toReceive = orders.filter(isToReceive)
  const toReceiveSum = toReceive.reduce((s, o) => s + Math.max(0, (Number(o.valor_total) || 0) - (Number(o.valor_pago) || 0)), 0)
  const low = products.filter(isLow)
  const undecidedSum = undecidedOrders.reduce((s, o) => s + o.saldo, 0)

  const items: { key: string; icon: typeof Cake; title: string; sub: string; href: string; cta: string }[] = []
  if (bdays.length) {
    const b = bdays[0]
    items.push({
      key: 'bday', icon: Cake,
      title: bdays.length === 1 ? b.c.nome : `${b.c.nome} e mais ${bdays.length - 1}`,
      sub: b.d === 0 ? 'faz aniversário hoje' : b.d === 1 ? 'faz aniversário amanhã' : `aniversário em ${b.d} dias`,
      href: '/clientes', cta: 'Parabenizar',
    })
  }
  if (toReceive.length) items.push({ key: 'rec', icon: Wallet, title: `${toReceive.length} ${toReceive.length === 1 ? 'ordem concluída' : 'ordens concluídas'} a receber`, sub: `${formatBRL(toReceiveSum)} em aberto`, href: '/ordens-servico', cta: 'Cobrar' })
  if (undecidedOrders.length) items.push({ key: 'undecided', icon: CircleDashed, title: `${undecidedOrders.length} ${undecidedOrders.length === 1 ? 'OS concluída sem decisão' : 'OS concluídas sem decisão'} de pagamento`, sub: `${formatBRL(undecidedSum)} ainda não lançado nem cobrado`, href: '/ordens-servico?pagamento=pendente', cta: 'Decidir' })
  if (inactive > 0) items.push({ key: 'gone', icon: UserX, title: `${inactive} ${inactive === 1 ? 'cliente sumida' : 'clientes sumidas'}`, sub: 'sem ordem há mais de 90 dias', href: '/clientes', cta: 'Ver' })
  if (low.length) items.push({ key: 'low', icon: Package, title: `${low.length} ${low.length === 1 ? 'material acabando' : 'materiais acabando'}`, sub: low.slice(0, 3).map((p) => p.nome).join(', '), href: '/estoque', cta: 'Repor' })

  return (
    <section aria-labelledby="rem-h" className="fin-card px-5 py-4">
      <h2 id="rem-h" className="fin-cap">Lembretes</h2>
      {items.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">Nenhum lembrete por agora.</p>
      ) : (
        <ul className="mt-1">
          {items.map((it) => (
            <li key={it.key} className="grid grid-cols-[32px_1fr_auto] items-center gap-3 border-t border-dashed border-border py-2.5 first:border-t-0">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#C8714A]/12 text-[#8A4B2C] dark:text-[#E39B78]"><it.icon className="h-4 w-4" aria-hidden="true" /></span>
              <span className="min-w-0"><b className="block truncate text-sm font-semibold">{it.title}</b><small className="block truncate text-[12.5px] text-muted-foreground">{it.sub}</small></span>
              <Link href={it.href} className="whitespace-nowrap text-[13px] font-semibold text-[#8A4B2C] hover:underline dark:text-[#E39B78]">{it.cta}</Link>
            </li>
          ))}
        </ul>
      )}
      {plan === 'free' && (
        <div className="mt-3 border-t border-dashed border-border pt-3">
          <p className="mb-1.5 flex justify-between text-xs text-muted-foreground">Plano Free <b className="text-[#8A4B2C] dark:text-[#E39B78]">{clientsCount} de 50 clientes</b></p>
          <div className="cli-thread" aria-hidden="true"><span style={{ transform: `scaleX(${Math.min(1, clientsCount / 50)})` }} /></div>
        </div>
      )}
    </section>
  )
}

/** linha do tempo pespontada do dia (ou das últimas atividades, se hoje ainda está quieto) */
function DayLine({ activities, isLoading }: { activities: Activity[]; isLoading: boolean }) {
  // Calculado só após montar no cliente — ler a data durante o render (SSR)
  // diverge do cliente se cruzar meia-noite, causando hydration mismatch (#418)
  const [today, setToday] = useState<string | null>(null)
  useEffect(() => { setToday(todayISO()) }, [])

  const todays = today ? activities.filter((a) => todayISO(new Date(a.timestamp)) === today) : []
  const list = (today && todays.length ? todays : activities).slice(0, 5).reverse()
  const outKinds = new Set(['payable', 'cashier_close', 'order_cancelled'])
  return (
    <section aria-labelledby="day-h" className="fin-card px-5 py-4">
      <h2 id="day-h" className="fin-cap mb-3">{todays.length ? 'O dia até agora' : 'Últimas atividades'}</h2>
      {isLoading ? <div className="h-16 animate-pulse rounded bg-muted" /> : list.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nada registrado ainda.</p>
      ) : (
        <ol className="day-line">
          {list.map((a) => (
            <li key={a.id} className={outKinds.has(a.type) ? 'out' : a.type === 'order_completed' ? 'done' : ''}>
              <span className="text-[12px] tabular-nums text-muted-foreground">{todays.length ? timeOf(a.timestamp) : new Date(a.timestamp).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })}</span>
              <b className="mt-0.5 block text-[13px] font-semibold">{a.title}</b>
              {a.description && <small className="block truncate text-[12px] text-muted-foreground">{a.description}</small>}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

/**
 * Checklist de ativação — o tour (AppTour) é um passeio passivo pelo menu,
 * sem forçar nenhuma ação real. Isso some assim que os 3 passos relevantes
 * pra esse usuário estiverem completos, e não some de novo depois (não
 * precisa persistir estado: se os 3 já existem, a condição nunca mais bate).
 */
function ActivationChecklist({
  hasServices, hasClients, hasOrders, onNewService, onNewClient, onNewOrder, canSeeServices, canSeeOrders,
}: {
  hasServices: boolean; hasClients: boolean; hasOrders: boolean
  onNewService: () => void; onNewClient: () => void; onNewOrder: () => void
  canSeeServices: boolean; canSeeOrders: boolean
}) {
  const steps = [
    canSeeServices && { key: 'service', label: 'Cadastre seu primeiro serviço', desc: 'O que seu ateliê oferece, com preço', done: hasServices, onClick: onNewService, icon: Scissors },
    { key: 'client', label: 'Cadastre sua primeira cliente', desc: 'Nome e telefone já bastam', done: hasClients, onClick: onNewClient, icon: UserPlus },
    canSeeOrders && { key: 'order', label: 'Crie sua primeira ordem de serviço', desc: 'Escolha a cliente e os serviços', done: hasOrders, onClick: onNewOrder, icon: Plus },
  ].filter((s): s is Exclude<typeof s, false> => s !== false)

  const doneCount = steps.filter((s) => s.done).length
  if (doneCount === steps.length) return null

  return (
    <section className="activ-card" aria-label="Primeiros passos">
      <div className="activ-head">
        <p className="activ-tag">Primeiros passos</p>
        <p className="activ-title">Faltam {steps.length - doneCount} de {steps.length} pra você começar a usar de verdade</p>
      </div>
      <ol className="activ-list">
        {steps.map((s) => (
          <li key={s.key} className={s.done ? 'is-done' : ''}>
            <button type="button" onClick={s.onClick} disabled={s.done} className="activ-step">
              <span className="activ-check" aria-hidden="true">{s.done ? <Check className="h-3.5 w-3.5" /> : <s.icon className="h-3.5 w-3.5" />}</span>
              <span className="activ-step-text">
                <b>{s.label}</b>
                <small>{s.desc}</small>
              </span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  )
}

function ProNudgeCard({ clientsUsed, clientsMax, ordersUsed, ordersMax }: {
  clientsUsed: number; clientsMax: number; ordersUsed: number; ordersMax: number
}) {
  const items = [
    { label: 'Clientes cadastrados', used: clientsUsed, max: clientsMax },
    { label: 'Ordens de serviço criadas', used: ordersUsed, max: ordersMax },
  ]
  const mostUsed = items.reduce((a, b) => (a.used / a.max > b.used / b.max ? a : b))
  const pct = Math.round((mostUsed.used / mostUsed.max) * 100)

  return (
    <section className="nudge-card" aria-label="Plano gratuito — uso">
      <div className="nudge-left">
        <p className="nudge-tag">Plano Gratuito</p>
        <p className="nudge-title">
          {pct >= 80
            ? <>Você está usando <strong>{pct}%</strong> do seu limite.</>
            : <>Aproveite mais com o <strong>Plano Pro</strong>.</>}
        </p>
        <p className="nudge-desc">
          Desbloqueie clientes e ordens ilimitadas, financeiro completo, controle de estoque e muito mais.
        </p>
        <Link href="/configuracoes?tab=assinatura" className="nudge-btn">
          Ver planos e preços →
        </Link>
      </div>
      <div className="nudge-bars">
        {items.map(({ label, used, max }) => {
          const p = Math.min(100, Math.round((used / max) * 100))
          const warn = p >= 80
          return (
            <div key={label} className="nudge-bar-wrap">
              <div className="nudge-bar-label"><span>{label}</span><span className={warn ? 'nudge-warn' : ''}>{used}/{max}</span></div>
              <div className="nudge-bar-track">
                <div className="nudge-bar-fill" style={{ width: `${p}%`, background: warn ? '#C8714A' : 'rgba(200,113,74,.45)' }} />
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}

const HOME_CSS = `
.day-line { list-style: none; margin: 0; padding: 0; display: grid; grid-auto-flow: column; grid-auto-columns: minmax(170px, 1fr); overflow-x: auto; scrollbar-width: thin; }
.day-line li { position: relative; min-width: 0; padding: 16px 14px 4px 0; }
.day-line li::before { content: ''; position: absolute; left: 0; right: 0; top: 4px; height: 2px; background: repeating-linear-gradient(90deg, var(--border) 0 5px, transparent 5px 8px); }
.day-line li::after { content: ''; position: absolute; left: 0; top: 0; width: 10px; height: 10px; border-radius: 50%; background: var(--card); border: 2px solid #C8714A; }
.day-line li.out::after { background: var(--foreground); border-color: var(--foreground); }
.day-line li.done::after { background: #C8714A; }
.nudge-card { display: flex; flex-wrap: wrap; gap: 20px; align-items: center; justify-content: space-between; padding: 20px 24px; border-radius: 14px; background: var(--card); border: 1px solid rgba(200,113,74,.2); }
.nudge-left { flex: 1; min-width: 200px; }
.nudge-tag { margin: 0 0 4px; font-size: 10.5px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; color: #C8714A; }
.nudge-title { margin: 0 0 6px; font-size: 15px; font-weight: 500; color: var(--foreground); }
.nudge-desc { margin: 0 0 14px; font-size: 13px; line-height: 1.6; color: var(--muted-foreground); }
.nudge-btn { display: inline-flex; align-items: center; font-size: 13px; font-weight: 600; color: #C8714A; text-decoration: none; }
.nudge-btn:hover { color: #d4875a; }
.nudge-bars { flex: 1; min-width: 180px; display: flex; flex-direction: column; gap: 10px; }
.nudge-bar-wrap {}
.nudge-bar-label { display: flex; justify-content: space-between; font-size: 11.5px; color: var(--muted-foreground); margin-bottom: 4px; }
.nudge-warn { color: #C8714A; font-weight: 600; }
.nudge-bar-track { height: 5px; border-radius: 3px; background: var(--border); overflow: hidden; }
.nudge-bar-fill { height: 100%; border-radius: 3px; transition: width .4s ease; }
.activ-card { padding: 18px 22px; border-radius: 14px; background: var(--card); border: 1px solid rgba(200,113,74,.2); }
.activ-head { margin-bottom: 14px; }
.activ-tag { margin: 0 0 4px; font-size: 10.5px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; color: #C8714A; }
.activ-title { margin: 0; font-size: 14.5px; font-weight: 500; color: var(--foreground); }
.activ-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); }
.activ-step { display: flex; align-items: center; gap: 10px; width: 100%; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--border); background: var(--background); text-align: left; transition: border-color .15s, background-color .15s; }
.activ-step:hover:not(:disabled) { border-color: #C8714A; background: rgba(200,113,74,.05); }
.activ-step:disabled { cursor: default; opacity: .6; }
.activ-check { display: flex; align-items: center; justify-content: center; width: 28px; height: 28px; border-radius: 50%; background: rgba(200,113,74,.12); color: #C8714A; flex-shrink: 0; }
.is-done .activ-check { background: #C8714A; color: #fff; }
.activ-step-text { display: flex; flex-direction: column; min-width: 0; }
.activ-step-text b { font-size: 13px; font-weight: 600; color: var(--foreground); }
.is-done .activ-step-text b { text-decoration: line-through; color: var(--muted-foreground); }
.activ-step-text small { font-size: 11.5px; color: var(--muted-foreground); }
.nps-pop { position: fixed; right: 18px; bottom: 18px; z-index: 40; width: min(320px, calc(100vw - 36px)); padding: 16px 18px; border-radius: 14px; background: var(--card); border: 1px solid rgba(200,113,74,.25); box-shadow: 0 8px 28px rgba(0,0,0,.12); }
.nps-close { position: absolute; top: 10px; right: 12px; border: 0; background: none; font-size: 18px; line-height: 1; color: var(--muted-foreground); cursor: pointer; }
.nps-close:hover { color: var(--foreground); }
.nps-question { margin: 0 0 12px; font-size: 13.5px; font-weight: 500; color: var(--foreground); padding-right: 18px; }
.nps-scale { display: grid; grid-template-columns: repeat(11, 1fr); gap: 3px; }
.nps-score { height: 28px; border-radius: 7px; border: 1px solid var(--border); background: var(--background); font-size: 11px; font-weight: 600; color: var(--foreground); cursor: pointer; transition: border-color .15s, background-color .15s; }
.nps-score:hover { border-color: #C8714A; }
.nps-score[aria-pressed="true"] { background: #C8714A; border-color: #C8714A; color: #fff; }
.nps-comment { width: 100%; margin-top: 10px; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--border); background: var(--background); font-size: 12.5px; color: var(--foreground); resize: none; }
.nps-send { margin-top: 10px; width: 100%; justify-content: center; }
`
