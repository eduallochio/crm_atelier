// Catálogo dos 16 templates de email do sistema (emails/*.html), usado pela
// Central de Emails em /admin/emails: lista pra visualização + metadados de
// quais podem ser reenviados manualmente pra uma organização específica.
export type EmailTemplateGroup = 'transacional' | 'marketing'

export interface EmailTemplateInfo {
  key: string
  label: string
  group: EmailTemplateGroup
  // Só templates reenviáveis mostram o botão "Enviar" na tela — os que
  // dependem de token real do Supabase Auth (confirmar-email,
  // redefinir-senha, trocar-email) ou de um convite pendente real
  // (convite-equipe) ficam só com preview.
  reenviavel: boolean
  // Campanhas de marketing (as 6 já existentes em lib/campaigns/registry.ts)
  // são enviadas pela rota app/api/admin/campaigns/[type]/route.ts, que já
  // existe e faz a revalidação de candidatos — a Central de Emails chama
  // essa mesma rota em vez de duplicar a lógica de envio.
  campaignType?: string
}

export const EMAIL_TEMPLATES: EmailTemplateInfo[] = [
  { key: 'confirmar-email', label: 'Confirmar email', group: 'transacional', reenviavel: false },
  { key: 'redefinir-senha', label: 'Redefinir senha', group: 'transacional', reenviavel: false },
  { key: 'trocar-email', label: 'Trocar email', group: 'transacional', reenviavel: false },
  { key: 'boas-vindas', label: 'Boas-vindas', group: 'transacional', reenviavel: true },
  { key: 'convite-equipe', label: 'Convite de equipe', group: 'transacional', reenviavel: false },
  { key: 'pagamento-confirmado', label: 'Pagamento confirmado', group: 'transacional', reenviavel: true },
  // Não reenviável: depende de um QR code/copia-e-cola de uma cobrança PIX
  // real e pendente no Asaas — reenviar fora desse fluxo geraria um email
  // com o campo de pagamento vazio, confuso pra quem recebe
  { key: 'pix-aguardando', label: 'PIX aguardando', group: 'transacional', reenviavel: false },
  { key: 'pagamento-atrasado', label: 'Pagamento atrasado', group: 'transacional', reenviavel: true },
  { key: 'limite-plano', label: 'Limite do plano Free', group: 'transacional', reenviavel: true },
  { key: 'assinatura-cancelada', label: 'Assinatura cancelada', group: 'transacional', reenviavel: true },
  { key: 'cobranca-gerada', label: 'Cobrança gerada', group: 'transacional', reenviavel: true },
  { key: 'reengagement', label: 'Reengajamento', group: 'marketing', reenviavel: true, campaignType: 'reengagement' },
  { key: 'low-usage', label: 'Uso baixo', group: 'marketing', reenviavel: true, campaignType: 'low-usage' },
  { key: 'bonus-ending', label: 'Bônus acabando', group: 'marketing', reenviavel: true, campaignType: 'bonus-ending' },
  { key: 'product-news', label: 'Novidades', group: 'marketing', reenviavel: true, campaignType: 'product-news' },
  { key: 'activation-nudge', label: 'Primeiros passos', group: 'marketing', reenviavel: true, campaignType: 'activation-nudge' },
]
