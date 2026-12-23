import { NextResponse } from 'next/server'
import { requireMasterFast } from '@/lib/auth/session'
import {
  buildConfirmarEmailHtml,
  buildRedefinirSenhaHtml,
  buildTrocarEmailHtml,
  buildBoasVindasHtml,
  buildConviteEquipeHtml,
  buildPagamentoConfirmadoHtml,
  buildPixAguardandoHtml,
  buildPagamentoAtrasadoHtml,
  buildLimitePlanoHtml,
  buildAssinaturaCanceladaHtml,
  buildCobrancaGeradaHtml,
  buildReengajamentoHtml,
  buildUsoBaixoHtml,
  buildBonusAcabandoHtml,
  buildNovidadesHtml,
  buildPrimeirosPassosHtml,
} from '@/lib/email'
import { logServerError } from '@/lib/log-error'

// organizationId fictício só para templates que montam o link de
// descadastro (campanhas de marketing) — não existe organização real
// aqui, o token não precisa (nem deve) ser válido contra o banco
const PREVIEW_ORG_ID = '00000000-0000-0000-0000-000000000000'
const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? 'https://meuateliersistema.com.br'

// Dados fictícios pra renderizar qualquer um dos 16 templates sem depender
// de uma organização real — mesmo padrão de exemplo já usado em
// app/api/admin/campaigns/[type]/preview/route.ts, generalizado aqui pros
// 10 templates transacionais que não tinham preview nenhum até agora.
const TEMPLATE_PREVIEWS: Record<string, () => Promise<string> | string> = {
  'confirmar-email': () => buildConfirmarEmailHtml(`${APP_URL}/auth/confirm?token=exemplo`),
  'redefinir-senha': () => buildRedefinirSenhaHtml(`${APP_URL}/auth/reset?token=exemplo`),
  'trocar-email': () => buildTrocarEmailHtml('novo@exemplo.com', `${APP_URL}/auth/confirm?token=exemplo`),
  'boas-vindas': () => buildBoasVindasHtml('Maria'),
  'convite-equipe': () => buildConviteEquipeHtml({
    to: 'exemplo@email.com', dona: 'Maria', atelie: 'Ateliê Exemplo', papel: 'Costureira',
    urlConvite: `${APP_URL}/convite?token=exemplo`,
  }),
  'pagamento-confirmado': () => buildPagamentoConfirmadoHtml({
    ciclo: 'Mensal', forma: 'Cartão de crédito', data: new Date().toLocaleDateString('pt-BR'),
    proximaRenovacao: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toLocaleDateString('pt-BR'),
    valor: 'R$ 49,90',
  }),
  'pix-aguardando': () => buildPixAguardandoHtml({
    valor: 'R$ 49,90', validade: new Date(Date.now() + 24 * 60 * 60 * 1000).toLocaleDateString('pt-BR'),
    urlPagamento: `${APP_URL}/configuracoes?tab=assinatura`,
    pixCopiaCola: '00020126580014br.gov.bcb.pix0136exemplo-chave-pix-fake-520400005303986540549.905802BR5913Meu Atelier6008Exemplo62070503***6304ABCD',
  }),
  'pagamento-atrasado': () => buildPagamentoAtrasadoHtml({
    ciclo: 'Mensal', valor: 'R$ 49,90', vencimento: new Date().toLocaleDateString('pt-BR'), prazo: '3 dias',
    urlPagamento: `${APP_URL}/configuracoes?tab=assinatura`,
  }),
  'limite-plano': () => buildLimitePlanoHtml({
    percentual: '80%',
    clientesUso: '40', clientesMax: '50', pctClientes: '80%', corClientes: '#C8714A',
    ordensUso: '85', ordensMax: '100', pctOrdens: '85%', corOrdens: '#C8714A',
    servicosUso: '12', servicosMax: '20', pctServicos: '60%', corServicos: '#4F9D69',
  }),
  'assinatura-cancelada': () => buildAssinaturaCanceladaHtml({
    ciclo: 'Mensal', fimAcesso: new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toLocaleDateString('pt-BR'),
  }),
  'cobranca-gerada': () => buildCobrancaGeradaHtml({
    ciclo: 'Mensal', forma: 'PIX', valor: 'R$ 49,90', vencimento: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toLocaleDateString('pt-BR'),
  }),
  reengagement: () => buildReengajamentoHtml('Maria', PREVIEW_ORG_ID),
  'low-usage': () => buildUsoBaixoHtml('Maria', PREVIEW_ORG_ID),
  'bonus-ending': () => buildBonusAcabandoHtml('Maria', new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toLocaleDateString('pt-BR'), PREVIEW_ORG_ID),
  'product-news': () => buildNovidadesHtml('Maria', {
    titulo: 'Título da novidade', descricao: 'Descrição da novidade que será enviada.',
    ctaTexto: 'Ver novidade', ctaUrl: APP_URL,
  }, PREVIEW_ORG_ID),
  'activation-nudge': () => buildPrimeirosPassosHtml('Maria', PREVIEW_ORG_ID),
}

// GET — preview de qualquer um dos 16 templates, com dados fictícios. Lista
// usada em /admin/emails; EMAIL_TEMPLATES (lib/campaigns/email-templates.ts)
// decide quais desses também ganham botão de enviar na tela.
export async function GET(_request: Request, { params }: { params: Promise<{ template: string }> }) {
  try {
    await requireMasterFast()
    const { template } = await params
    const build = TEMPLATE_PREVIEWS[template]
    if (!build) {
      return NextResponse.json({ error: 'Template inválido' }, { status: 400 })
    }
    const html = await build()
    return new NextResponse(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED' || (error as Error).message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 403 })
    }
    logServerError('[GET /api/admin/emails/[template]/preview]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
