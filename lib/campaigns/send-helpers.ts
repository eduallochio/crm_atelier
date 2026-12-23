// Intervalo mínimo entre reenvios da mesma campanha para a mesma organização
// — evita mandar o mesmo email de reengajamento/uso-baixo toda vez que o
// cron roda para quem nunca reage. Decisão do usuário: 14 dias.
const MIN_RESEND_INTERVAL_DAYS = 14

export function canResend(lastSentAt: string | null): boolean {
  if (!lastSentAt) return true
  const cutoff = Date.now() - MIN_RESEND_INTERVAL_DAYS * 24 * 60 * 60 * 1000
  return new Date(lastSentAt).getTime() < cutoff
}
