'use client'

import React from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'

interface Props {
  children: React.ReactNode
}

interface State {
  hasError: boolean
  error: Error | null
}

// Indícios de que uma extensão/serviço de tradução alterou o DOM antes da hidratação
// (causa comum do React #418 em Chrome mobile — Google Translate reescreve texto do servidor)
function detectTranslationInterference(): Record<string, unknown> {
  try {
    const html = document.documentElement
    return {
      htmlLang:        html.lang || null,
      htmlClassName:   html.className || null,
      hasGoogleTranslateEl: !!document.querySelector('.goog-te-banner-frame, #google_translate_element, .skiptranslate'),
      navigatorLanguage: navigator.language,
    }
  } catch {
    return {}
  }
}

// Contexto extra para diagnosticar hydration mismatch (#418) sem precisar
// decodificar o stack trace — que no React minificado nunca aponta pro
// componente real, só pro código interno do React que detecta o erro.
function captureHydrationContext(): Record<string, unknown> {
  try {
    const body = document.body
    return {
      // Referrer revela se veio de um in-app browser (WhatsApp/Instagram/etc.),
      // que usa um webview com user-agent/viewport diferentes do Chrome real
      referrer: document.referrer || null,
      // Snapshot truncado do DOM — pode mostrar atributo/texto divergente
      // mesmo que o React já tenha reconciliado parte da árvore
      bodyHtmlSnippet: body?.outerHTML?.slice(0, 1500) ?? null,
      visualViewportHeight: window.visualViewport?.height ?? null,
      innerHeightVsVisual: window.visualViewport
        ? window.innerHeight - window.visualViewport.height
        : null,
      isStandalonePwa: window.matchMedia('(display-mode: standalone)').matches,
    }
  } catch {
    return {}
  }
}

// ChunkLoadError acontece quando a página já estava aberta no navegador e um
// deploy novo substituiu os arquivos estáticos (o hash do chunk antigo não
// existe mais no CDN) — não é um bug de lógica, é esperado em qualquer app
// com build versionada. Um reload real (não o reset() do error.tsx, que só
// re-renderiza o React Server Component sem buscar os assets de novo) busca
// a build atual e resolve sozinho, sem o usuário precisar descobrir isso.
export function isChunkLoadError(error: Error): boolean {
  return error.name === 'ChunkLoadError' || /Failed to load chunk|Loading chunk .* failed/.test(error.message)
}

const CHUNK_RELOAD_KEY = 'chunk-load-error-reload-at'
const CHUNK_RELOAD_COOLDOWN_MS = 10_000

/**
 * Recarrega a página uma vez ao detectar ChunkLoadError. Guarda o horário do
 * último reload em sessionStorage para nunca entrar em loop — se o erro
 * persistir mesmo depois do reload (CDN realmente fora do ar, não só build
 * trocada), desiste e deixa a tela de erro normal aparecer.
 */
export function reloadOnChunkLoadError(error: Error): boolean {
  if (!isChunkLoadError(error)) return false
  try {
    const lastReload = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) ?? 0)
    if (Date.now() - lastReload < CHUNK_RELOAD_COOLDOWN_MS) return false
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()))
  } catch {
    // sessionStorage indisponível (modo privado/bloqueado) — recarrega mesmo
    // assim, sem a proteção contra loop
  }
  window.location.reload()
  return true
}

async function reportError(error: Error, componentStack?: string, errorType = 'boundary', extra?: Record<string, unknown>) {
  try {
    const isHydrationError = /Minified React error #418|Hydration failed/.test(error.message)
    // Hydration mismatch em PWA instalada é ruído estrutural, não um bug acionável —
    // o React serializa o HTML no servidor mas o contexto da PWA (service worker,
    // display-mode: standalone) altera o ambiente de hidratação de forma não
    // controlável pelo código da app. Silencia para não poluir o painel de erros.
    if (isHydrationError && window.matchMedia('(display-mode: standalone)').matches) return
    await fetch('/api/admin/errors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message:        error.message,
        stack:          error.stack,
        componentStack,
        errorType,
        severity:       'error',
        url:            window.location.href,
        extra: {
          ...detectTranslationInterference(),
          screenWidth:  window.innerWidth,
          screenHeight: window.innerHeight,
          ...(isHydrationError ? captureHydrationContext() : {}),
          ...extra,
        },
      }),
    })
  } catch {
    // silencioso — não deixar o reporter causar mais erros
  }
}

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props)
    this.state = { hasError: false, error: null }
  }

  static getDerivedStateFromError(error: Error): State {
    if (error.message === 'NEXT_REDIRECT' || error.message?.startsWith('NEXT_')) {
      return { hasError: false, error: null }
    }
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    if (error.message === 'NEXT_REDIRECT' || error.message?.startsWith('NEXT_')) return
    if (reloadOnChunkLoadError(error)) return
    reportError(error, info.componentStack ?? undefined, 'boundary')
  }

  render() {
    if (this.state.hasError) {
      const isDev = process.env.NODE_ENV === 'development'
      return (
        <div className="min-h-[300px] flex flex-col items-center justify-center gap-4 p-8 text-center">
          <div className="w-12 h-12 rounded-full bg-red-100 dark:bg-red-950/50 flex items-center justify-center">
            <AlertTriangle className="h-6 w-6 text-red-600 dark:text-red-400" />
          </div>
          <div>
            <p className="font-semibold text-foreground mb-1">Algo deu errado</p>
            <p className="text-sm text-muted-foreground max-w-sm">
              {isDev
                ? (this.state.error?.message || 'Erro inesperado')
                : 'Ocorreu um erro inesperado. Nossa equipe foi notificada.'}
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="gap-2"
            onClick={() => {
              this.setState({ hasError: false, error: null })
              window.location.reload()
            }}
          >
            <RefreshCw className="h-4 w-4" />
            Recarregar página
          </Button>
        </div>
      )
    }
    return this.props.children
  }
}

// Hook para capturar erros globais (unhandledrejection + onerror)
export function useGlobalErrorReporter() {
  React.useEffect(() => {
    const handleError = (event: ErrorEvent) => {
      if (event.message === 'NEXT_REDIRECT' || event.message?.startsWith('NEXT_')) return
      // event.error preserva o stack real (com o número do erro React, ex: #418);
      // event.message sozinho perde essa informação
      const error = event.error instanceof Error ? event.error : new Error(event.message)
      reportError(error, undefined, 'runtime', {
        filename: event.filename || null,
        lineno:   event.lineno ?? null,
        colno:    event.colno ?? null,
      })
    }

    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      const error = event.reason instanceof Error
        ? event.reason
        : new Error(String(event.reason))
      if (error.message === 'NEXT_REDIRECT' || error.message?.startsWith('NEXT_')) return
      reportError(error, undefined, 'unhandled_promise')
    }

    window.addEventListener('error', handleError)
    window.addEventListener('unhandledrejection', handleUnhandledRejection)

    return () => {
      window.removeEventListener('error', handleError)
      window.removeEventListener('unhandledrejection', handleUnhandledRejection)
    }
  }, [])
}
