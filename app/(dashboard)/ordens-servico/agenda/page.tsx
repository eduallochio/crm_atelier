'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronLeft, ChevronRight, CalendarDays } from 'lucide-react'
import { Header } from '@/components/layouts/header'
import { HelpSectionLink } from '@/components/layouts/help-section-link'
import { useServiceOrders } from '@/hooks/use-service-orders'
import { ORDER_STATUS, deadlineLabel, isOpen, numeroOS, parseLocalDate } from '@/components/dashboard/order-utils'
import { cn } from '@/lib/utils'
import type { ServiceOrder } from '@/lib/validations/service-order'

const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
const MESES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
]

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const TONE_CLS: Record<'late' | 'soon' | 'ok', string> = {
  late: 'bg-destructive/10 text-destructive hover:bg-destructive/15',
  soon: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 hover:bg-amber-500/15',
  ok:   'bg-muted text-foreground hover:bg-muted/70',
}

/** Grade do mês — cada dia mostra as ordens em aberto com entrega prevista nele */
export default function AgendaOrdensPage() {
  const router = useRouter()
  const { data: orders = [], isLoading } = useServiceOrders()
  const [mesVisivel, setMesVisivel] = useState(() => {
    const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0)
    return d
  })

  const porDia = useMemo(() => {
    const map = new Map<string, ServiceOrder[]>()
    for (const o of orders) {
      if (!isOpen(o)) continue
      const d = parseLocalDate(o.data_prevista)
      if (!d) continue
      const key = dayKey(d)
      const list = map.get(key) ?? []
      list.push(o)
      map.set(key, list)
    }
    return map
  }, [orders])

  const dias = useMemo(() => {
    const ano = mesVisivel.getFullYear()
    const mes = mesVisivel.getMonth()
    const primeiroDia = new Date(ano, mes, 1)
    const ultimoDia = new Date(ano, mes + 1, 0)
    const inicioGrade = new Date(primeiroDia)
    inicioGrade.setDate(inicioGrade.getDate() - primeiroDia.getDay())
    const fimGrade = new Date(ultimoDia)
    fimGrade.setDate(fimGrade.getDate() + (6 - ultimoDia.getDay()))

    const out: { date: Date; inMonth: boolean; isToday: boolean }[] = []
    const hoje = new Date(); hoje.setHours(0, 0, 0, 0)
    for (let d = new Date(inicioGrade); d <= fimGrade; d.setDate(d.getDate() + 1)) {
      out.push({ date: new Date(d), inMonth: d.getMonth() === mes, isToday: d.getTime() === hoje.getTime() })
    }
    return out
  }, [mesVisivel])

  const mudarMes = (delta: number) => {
    setMesVisivel((prev) => {
      const next = new Date(prev)
      next.setMonth(next.getMonth() + delta)
      return next
    })
  }

  const irParaHoje = () => {
    const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0)
    setMesVisivel(d)
  }

  const abrirOrdem = (id: string) => router.push(`/ordens-servico?open=${id}`)

  return (
    <div>
      <Header
        title="Agenda"
        description="Entregas previstas por dia"
        action={<HelpSectionLink section="ordens-servico" />}
      />
      <div className="p-3 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => mudarMes(-1)} aria-label="Mês anterior"
              className="cli-ghost" style={{ minHeight: 36, padding: '0 10px' }}>
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <h2 className="min-w-[180px] text-center font-serif-display text-xl text-foreground">
              {MESES[mesVisivel.getMonth()]} de {mesVisivel.getFullYear()}
            </h2>
            <button type="button" onClick={() => mudarMes(1)} aria-label="Próximo mês"
              className="cli-ghost" style={{ minHeight: 36, padding: '0 10px' }}>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <button type="button" onClick={irParaHoje} className="cli-ghost" style={{ minHeight: 36 }}>
            <CalendarDays className="h-4 w-4" aria-hidden="true" />
            Hoje
          </button>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center min-h-[40vh]">
            <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <div className="rounded-xl border border-border overflow-hidden bg-card">
            <div className="grid grid-cols-7 border-b border-border bg-muted/40">
              {DIAS_SEMANA.map((d) => (
                <div key={d} className="px-2 py-2 text-center text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {d}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7">
              {dias.map(({ date, inMonth, isToday }) => {
                const key = dayKey(date)
                const ordensDoDia = porDia.get(key) ?? []
                const visiveis = ordensDoDia.slice(0, 3)
                const resto = ordensDoDia.length - visiveis.length
                return (
                  <div
                    key={key}
                    className={cn(
                      'min-h-[110px] border-b border-r border-border/60 p-1.5 sm:p-2',
                      !inMonth && 'bg-muted/20',
                    )}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className={cn(
                        'inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-medium',
                        isToday ? 'bg-[#C8714A] text-white' : inMonth ? 'text-foreground' : 'text-muted-foreground/50',
                      )}>
                        {date.getDate()}
                      </span>
                    </div>
                    <div className="space-y-1">
                      {visiveis.map((o) => {
                        const label = deadlineLabel(o)
                        const tone = label?.tone ?? 'ok'
                        return (
                          <button
                            key={o.id}
                            type="button"
                            onClick={() => abrirOrdem(o.id)}
                            title={`${numeroOS(o.numero)} — ${o.client?.nome ?? 'Sem cliente'} — ${ORDER_STATUS[o.status].label}`}
                            className={cn(
                              'w-full truncate rounded px-1.5 py-0.5 text-left text-[11px] font-medium transition-colors',
                              TONE_CLS[tone],
                            )}
                          >
                            {o.client?.nome ?? numeroOS(o.numero)}
                          </button>
                        )
                      })}
                      {resto > 0 && (
                        <p className="px-1.5 text-[11px] text-muted-foreground">+{resto} mais</p>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
