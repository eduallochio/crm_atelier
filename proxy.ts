import { NextResponse, type NextRequest } from 'next/server'
import { updateSession } from '@/lib/supabase/middleware'

export default async function proxy(request: NextRequest) {
  const { nextUrl } = request

  const isAuthRoute =
    nextUrl.pathname.startsWith('/login') ||
    nextUrl.pathname.startsWith('/cadastro') ||
    nextUrl.pathname.startsWith('/esqueci-senha') ||
    nextUrl.pathname.startsWith('/redefinir-senha') ||
    nextUrl.pathname.startsWith('/confirmar-email')
  const isApiRoute      = nextUrl.pathname.startsWith('/api')
  const isAuthCallback  = nextUrl.pathname.startsWith('/auth/callback')
  const isAdminRoute    = nextUrl.pathname.startsWith('/admin')
  const isMaintenancePage = nextUrl.pathname === '/manutencao'

  // API e callback OAuth: apenas atualiza sessão
  if (isApiRoute || isAuthCallback) {
    return await updateSession(request).then((r) => r.supabaseResponse)
  }

  // Rotas sempre acessíveis sem verificação de sessão
  if (
    isMaintenancePage ||
    nextUrl.pathname.startsWith('/lgpd') ||
    nextUrl.pathname.startsWith('/termos') ||
    nextUrl.pathname.startsWith('/privacidade') ||
    nextUrl.pathname.startsWith('/promo')
  ) {
    return await updateSession(request).then((r) => r.supabaseResponse)
  }

  const { supabaseResponse, user, error } = await updateSession(request)
  const isLoggedIn = !!user
  const isMaster   = user?.app_metadata?.is_master === true

  // Diagnóstico temporário: login com Google às vezes volta deslogado para
  // /login mesmo com o callback OAuth tendo confirmado sucesso nos logs do
  // Supabase — sem nenhum erro visível em lugar nenhum. Se a navegação para
  // cá veio direto do /auth/callback (marcado por um cookie de 30s, mais
  // confiável que o header referer, que o navegador costuma omitir/trocar em
  // navegação cross-origin) e mesmo assim não há sessão, loga o estado dos
  // cookies e o erro de getUser() para achar a causa real.
  const cameFromOAuthCallback = request.cookies.has('oauth_callback_marker')
  if (cameFromOAuthCallback) {
    supabaseResponse.cookies.delete('oauth_callback_marker')
    if (!isLoggedIn) {
      const { logServerError } = await import('@/lib/log-error')
      logServerError(
        'proxy:logged-out-after-oauth-callback',
        new Error(error?.message ?? 'getUser() retornou null sem erro'),
        {
          path: nextUrl.pathname,
          errorCode: error?.code,
          errorStatus: error?.status,
          cookieNames: request.cookies.getAll().map((c) => c.name),
        }
      ).catch(() => { /* não bloqueia a navegação */ })
    }
  }

  // Landing page: usuário logado vai ao dashboard
  if (nextUrl.pathname === '/') {
    if (isLoggedIn) return NextResponse.redirect(new URL('/dashboard', nextUrl))
    return supabaseResponse
  }

  // Rotas /admin/* — exige master
  if (isAdminRoute) {
    if (!isLoggedIn) return NextResponse.redirect(new URL('/login', nextUrl))
    if (!isMaster)   return NextResponse.redirect(new URL('/dashboard', nextUrl))
    return supabaseResponse
  }

  const isPasswordResetRoute =
    nextUrl.pathname.startsWith('/redefinir-senha') ||
    nextUrl.pathname.startsWith('/confirmar-email')

  // Logado tentando acessar auth routes → dashboard
  if (isLoggedIn && isAuthRoute && !isPasswordResetRoute) {
    return NextResponse.redirect(new URL('/dashboard', nextUrl))
  }

  // Não logado em rota protegida → login
  if (!isLoggedIn && !isAuthRoute) {
    return NextResponse.redirect(new URL('/login', nextUrl))
  }

  return supabaseResponse
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|html|mp4|webm|js|json|txt|xml|woff2?)$).*)',
  ],
}
