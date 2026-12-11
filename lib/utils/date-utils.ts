/**
 * Formata uma data "pura" (coluna `date` do Postgres, sem hora/fuso — ex:
 * data_prevista de OS) como dd/MM/yyyy. NUNCA usar `new Date(dateOnlyString)`
 * pra isso: o JS interpreta "2026-12-15" como meia-noite UTC, e ao formatar
 * no fuso local (Brasil, UTC-3) ela volta para 14/12 às 21h — um dia a menos.
 * Extrai os dígitos direto da string, sem nunca instanciar Date.
 */
export function formatDateOnly(value: string | null | undefined): string {
  if (!value) return ''
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  if (!m) return ''
  return `${m[3]}/${m[2]}/${m[1]}`
}

/**
 * Calcula o início/fim do "ciclo financeiro" de uma organização (ex: dia 5
 * a dia 4 do mês seguinte, em vez do mês calendário 1º-ao-último-dia).
 * `startDay` vem de org_financial_settings.billing_cycle_start_day (1-28).
 *
 * `cyclesAgo` desloca o resultado em ciclos completos pra trás (0 = ciclo
 * que contém `reference`, 1 = ciclo anterior, etc.) — usado tanto para
 * "mês atual"/"mês passado" quanto para o gráfico de fluxo de caixa dos
 * últimos N ciclos.
 *
 * Com startDay=1 o resultado é idêntico ao mês calendário de sempre (nenhum
 * impacto em organizações que nunca configuraram isso).
 */
export function getBillingCycleRange(reference: Date, startDay: number, cyclesAgo: number = 0): { start: Date; end: Date } {
  // Se o dia da referência ainda não chegou no startDay deste mês, o ciclo
  // atual começou no mês anterior (ex: startDay=5, referência dia 3 →
  // ciclo corrente é 5/mês-passado a 4/este-mês).
  const refDay = reference.getDate()
  // cycleAnchorMonth pode sair do range 0-11 (negativo em cyclesAgo grande,
  // ou virada de ano) — não é um bug: o construtor Date() do JS normaliza
  // monthIndex fora de 0-11 automaticamente, recalculando o ano certo
  // (ex: new Date(2027, -1, 5) vira 5/dez/2026). Testado manualmente com
  // cyclesAgo até 13 cruzando duas viradas de ano, sem overlap nem gap.
  const cycleAnchorMonth = reference.getMonth() - (refDay < startDay ? 1 : 0) - cyclesAgo

  const start = new Date(reference.getFullYear(), cycleAnchorMonth, startDay, 0, 0, 0, 0)
  const end = new Date(reference.getFullYear(), cycleAnchorMonth + 1, startDay - 1, 23, 59, 59, 999)
  return { start, end }
}

export function getRelativeTime(date: string | Date): string {
  const now = new Date()
  const then = new Date(date)
  const diffInSeconds = Math.floor((now.getTime() - then.getTime()) / 1000)

  if (diffInSeconds < 60) {
    return 'agora mesmo'
  }

  const diffInMinutes = Math.floor(diffInSeconds / 60)
  if (diffInMinutes < 60) {
    return `há ${diffInMinutes} ${diffInMinutes === 1 ? 'minuto' : 'minutos'}`
  }

  const diffInHours = Math.floor(diffInMinutes / 60)
  if (diffInHours < 24) {
    return `há ${diffInHours} ${diffInHours === 1 ? 'hora' : 'horas'}`
  }

  const diffInDays = Math.floor(diffInHours / 24)
  if (diffInDays === 1) {
    return 'ontem'
  }
  if (diffInDays < 7) {
    return `há ${diffInDays} dias`
  }

  const diffInWeeks = Math.floor(diffInDays / 7)
  if (diffInWeeks < 4) {
    return `há ${diffInWeeks} ${diffInWeeks === 1 ? 'semana' : 'semanas'}`
  }

  const diffInMonths = Math.floor(diffInDays / 30)
  if (diffInMonths < 12) {
    return `há ${diffInMonths} ${diffInMonths === 1 ? 'mês' : 'meses'}`
  }

  const diffInYears = Math.floor(diffInDays / 365)
  return `há ${diffInYears} ${diffInYears === 1 ? 'ano' : 'anos'}`
}
