import { createHmac, timingSafeEqual } from 'crypto'

// Token de descadastro de emails de marketing/retenção — assinado por HMAC
// para ser verificável sem login (o link é clicado direto no cliente de
// email). Mesmo princípio de comparação em tempo constante já usado em
// lib/cron-auth.ts, mas aqui o "segredo" é uma assinatura por organização,
// não um valor fixo — qualquer um pode ver a URL, então ela precisa provar
// que foi gerada pelo servidor para aquele organizationId específico.
function getSecret(): string {
  const secret = process.env.UNSUBSCRIBE_SECRET ?? process.env.CRON_SECRET
  if (!secret) throw new Error('UNSUBSCRIBE_SECRET/CRON_SECRET não configurado')
  return secret
}

export function signUnsubscribeToken(organizationId: string): string {
  return createHmac('sha256', getSecret()).update(organizationId).digest('hex')
}

export function verifyUnsubscribeToken(organizationId: string, token: string): boolean {
  let expected: string
  try {
    expected = signUnsubscribeToken(organizationId)
  } catch {
    return false
  }
  const a = Buffer.from(token)
  const b = Buffer.from(expected)
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

export function unsubscribeUrl(organizationId: string): string {
  const token = signUnsubscribeToken(organizationId)
  const base = process.env.NEXT_PUBLIC_APP_URL ?? 'https://meuateliersistema.com.br'
  return `${base}/api/unsubscribe?org=${organizationId}&token=${token}`
}
