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
