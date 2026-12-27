import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { logServerError } from '@/lib/log-error'

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  const next = searchParams.get('next') ?? '/dashboard'

  // Em produção atrás de proxy (Vercel), usar o host do header forwarded
  const forwardedHost = request.headers.get('x-forwarded-host')
  const isLocalEnv = process.env.NODE_ENV === 'development'
  const baseUrl = isLocalEnv
    ? origin
    : forwardedHost
      ? `https://${forwardedHost}`
      : origin

  if (!code) {
    logServerError('auth/callback:missing-code', new Error('code ausente na query string'), {
      searchParams: Object.fromEntries(searchParams.entries()),
    }).catch(() => { /* não bloqueia o redirect */ })
  }

  if (code) {
    const cookieStore = await cookies()

    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() { return cookieStore.getAll() },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            )
          },
        },
      }
    )

    const { data, error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      const userId = data.user?.id

      // No primeiro login via Google, o profile só existe depois do trigger
      // handle_new_user (assíncrono em relação ao INSERT em auth.users) —
      // sem essa espera, o redirect pra /dashboard chega antes do trigger
      // terminar, getSessionUser() não acha o profile, e a pessoa "parece"
      // deslogada mesmo com sessão válida (mesmo padrão de espera já usado
      // no cadastro por email/senha em app/(auth)/actions.ts). Isso explica
      // por que cadastros via Google usavam o sistema bem menos depois.
      if (userId) {
        await waitForProfile(userId)
      }

      // Login social (Google) cria organização + profile pelo trigger
      // handle_new_user, mas não passa pelo formulário de cadastro (app/
      // (auth)/actions.ts), que é o único lugar que disparava o email de
      // boas-vindas e a notificação do Telegram — ficavam sempre sem enviar
      // para quem entrava direto com Google. Roda só no primeiro login
      // (profile criado há poucos segundos); não bloqueia o redirect.
      if (userId) {
        notifyFirstLoginIfNeeded(userId).catch(() => { /* não bloqueia o login */ })
      }
      const response = NextResponse.redirect(`${baseUrl}${next}`)
      // Diagnóstico temporário: marca que a próxima navegação veio de um
      // callback OAuth bem-sucedido, para o proxy.ts conseguir detectar se o
      // usuário volta deslogado mesmo assim — não dá pra usar o header
      // referer pra isso (removido/trocado pelo navegador em boa parte das
      // navegações cross-origin, inclusive possivelmente neste bug).
      response.cookies.set('oauth_callback_marker', '1', { maxAge: 30, httpOnly: true, sameSite: 'lax', path: '/' })
      return response
    }

    // Diagnóstico temporário: exchangeCodeForSession falhando de forma
    // intermitente mesmo com o Supabase Auth confirmando login OK nos seus
    // próprios logs (requisição /callback com status 302) — sem rastro do
    // motivo real em lugar nenhum. Loga o erro exato para investigar a
    // próxima ocorrência; remover depois de identificada a causa.
    logServerError('auth/callback:exchangeCodeForSession', error, {
      errorCode: error.code,
      errorStatus: error.status,
      errorName: error.name,
      hasSession: !!data.session,
      hasUser: !!data.user,
      // Tamanhos/prefixos (nunca o valor inteiro) do cookie do code verifier,
      // pra descartar/confirmar corrupção de valor (ex: truncamento) em vez
      // de ausência — o cookie aparece em cookieNames, então não está
      // faltando; o decodeChunkedCookieValue do @supabase/ssr trata qualquer
      // falha de decode/JSON.parse como "ausente", daí o mesmo erro.
      cookies: cookieStore.getAll().map((c) => ({
        name: c.name,
        len: c.value.length,
        prefix: c.value.slice(0, 12),
      })),
      host: request.headers.get('host'),
      forwardedHost: request.headers.get('x-forwarded-host'),
    }).catch(() => { /* não bloqueia o redirect */ })
  }

  return NextResponse.redirect(`${baseUrl}/login?error=oauth`)
}

// Aguarda até ~1.5s o trigger handle_new_user criar o profile (login
// recorrente: já existe de cara, sai no primeiro loop sem atraso real).
// Se esgotar as tentativas, segue o redirect mesmo assim — não trava a
// pessoa indefinidamente por uma falha real do trigger; nesse caso raro
// getSessionUser() ainda vai tratar como deslogado, igual ao sintoma atual.
async function waitForProfile(userId: string) {
  const { db } = await import('@/lib/db')
  const { profiles } = await import('@/lib/db/schema')
  const { eq } = await import('drizzle-orm')

  for (let i = 0; i < 5; i++) {
    const [profile] = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(eq(profiles.id, userId))
      .limit(1)
    if (profile) return
    await new Promise((r) => setTimeout(r, 300))
  }

  logServerError('auth/callback:profile-not-ready', new Error('profile não encontrado após espera'), {
    userId,
  }).catch(() => { /* não bloqueia o redirect */ })
}

// Dispara boas-vindas (email + Telegram) só quando o profile do usuário foi
// criado há poucos segundos — sinal de que este é o primeiro login de
// verdade, não um retorno de quem já tem conta (o trigger handle_new_user
// roda uma única vez, no INSERT de auth.users, então profiles.created_at é
// o sinal mais confiável disponível, melhor que last_sign_in_at do Supabase
// Auth, que não fica populado de forma confiável logo após o OAuth)
async function notifyFirstLoginIfNeeded(userId: string) {
  const { db } = await import('@/lib/db')
  const { profiles, organizations } = await import('@/lib/db/schema')
  const { eq, and } = await import('drizzle-orm')

  const [row] = await db
    .select({
      fullName:       profiles.fullName,
      profileCreated: profiles.createdAt,
      orgName:        organizations.name,
    })
    .from(profiles)
    .innerJoin(organizations, eq(organizations.id, profiles.organizationId))
    .where(and(eq(profiles.id, userId), eq(profiles.isOwner, true)))
    .limit(1)

  if (!row?.profileCreated) return
  const ageMs = Date.now() - new Date(row.profileCreated).getTime()
  if (ageMs > 60_000) return // não é o primeiro login — já tinha conta

  const { createClient: createServiceClient } = await import('@supabase/supabase-js')
  const adminSupabase = createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )
  const { data: userData } = await adminSupabase.auth.admin.getUserById(userId)
  const email = userData?.user?.email
  const fullName = row.fullName || 'por aí'

  if (email) {
    try {
      const { sendBoasVindas } = await import('@/lib/email')
      await sendBoasVindas(email, fullName)
    } catch { /* não bloqueia o login */ }
  }

  try {
    const { notificarTelegram } = await import('@/lib/telegram')
    await notificarTelegram(
      `🆕 <b>Nova organização cadastrada (Google)</b>\n👤 ${fullName}\n📧 ${email ?? '—'}\n🏪 ${row.orgName}`
    )
  } catch { /* não bloqueia o login */ }
}
