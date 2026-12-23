import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { organizations } from '@/lib/db/schema'
import { eq } from 'drizzle-orm'
import { verifyUnsubscribeToken } from '@/lib/email/unsubscribe-token'
import { logServerError } from '@/lib/log-error'

// Página HTML simples (sem React/JS) — pensada para ser aberta direto do
// link clicado num cliente de email, sem precisar de login. Mesma paleta
// visual dos templates em emails/*.html, pra manter a identidade ao sair
// do email e cair numa página do navegador.
function page(title: string, message: string): string {
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} — Meu Atelier Sistema</title>
<style>
  body { margin:0; padding:0; background:#F0E7DA; font-family:'DM Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; }
  .wrap { max-width:480px; margin:0 auto; padding:64px 24px; text-align:center; }
  h1 { font-family:Georgia, 'Times New Roman', serif; font-size:26px; font-weight:500; color:#2C1810; margin:0 0 12px; }
  p { font-size:15px; line-height:1.6; color:#6E5E4F; margin:0; }
  a { color:#8A4B2C; }
</style>
</head>
<body>
  <div class="wrap">
    <h1>${title}</h1>
    <p>${message}</p>
  </div>
</body>
</html>`
}

function respond(status: number, title: string, message: string) {
  return new NextResponse(page(title, message), {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  })
}

// GET — clicado direto do rodapé dos emails de marketing/retenção
// (reengajamento, uso-baixo, bônus-acabando, novidades, primeiros-passos).
// Sem requireAuth: precisa funcionar para quem não está logado. A
// autenticidade vem do token HMAC, não de sessão.
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const organizationId = searchParams.get('org')
  const token = searchParams.get('token')

  if (!organizationId || !token || !verifyUnsubscribeToken(organizationId, token)) {
    return respond(400, 'Link inválido', 'Este link de descadastro não é válido ou já expirou.')
  }

  try {
    await db
      .update(organizations)
      .set({ marketingOptOut: true, marketingOptOutAt: new Date() })
      .where(eq(organizations.id, organizationId))
  } catch (error) {
    logServerError('[GET /api/unsubscribe]', error, { organizationId })
    return respond(500, 'Algo deu errado', 'Não conseguimos processar seu pedido agora. Tente novamente em alguns minutos.')
  }

  return respond(
    200,
    'Você não receberá mais esses emails',
    'Cancelamos o envio de emails de novidades e retenção para o seu ateliê. Você continua recebendo emails importantes sobre sua conta e pagamentos.'
  )
}
