import { createBrowserClient } from '@supabase/ssr'
import type { Database } from '@/types/database.types'

export function createClient() {
  return createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: {
        // createBrowserClient ignora `storage` customizado e sempre usa
        // cookies (ver @supabase/ssr) — mas esse override estava presente
        // durante a investigação do bug "PKCE code verifier not found"
        // (cookie do code verifier chegando com valor vazio no callback).
        // Removido como teste dirigido: se o SDK real tiver algum efeito
        // colateral não documentado com storage customizado durante o
        // fluxo OAuth, isso elimina a variável.
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    }
  )
}
