import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { formatDateOnly } from '@/lib/utils/date-utils'
import type { ServiceOrder } from '@/lib/validations/service-order'
import type { OrganizationData } from '@/lib/utils/thermal-printer'

/** Também usado em order-settings-form.tsx como valor inicial do campo (editável), não só como fallback aqui */
export const CLAUSULA_CONTRATO_PADRAO =
  'O prazo de entrega pode variar conforme a disponibilidade de materiais. ' +
  'Peças não retiradas em até 30 dias após a conclusão poderão ser doadas ou ' +
  'descartadas, sem direito a reembolso do valor pago.'

/** Campos numeric do Drizzle chegam como string — converter sempre antes de somar/exibir */
function normalizeOrder(order: ServiceOrder): ServiceOrder {
  return {
    ...order,
    valor_total:         Number(order.valor_total ?? 0),
    valor_entrada:       Number(order.valor_entrada ?? 0),
    valor_pago:          Number(order.valor_pago ?? 0),
    desconto_valor:      Number(order.desconto_valor ?? 0),
    desconto_percentual: Number(order.desconto_percentual ?? 0),
    items: order.items?.map(i => ({
      ...i,
      quantidade:     Number(i.quantidade ?? 1),
      valor_unitario: Number(i.valor_unitario ?? 0),
      valor_total:    Number(i.valor_total ?? 0),
    })),
  }
}

const brl = (n: number) => `R$ ${n.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
const numeroOS = (n: number) => (n === 0 ? '#PRÉVIA' : `#${n.toString().padStart(6, '0')}`)

/**
 * Monta o contrato formal em A4 (itens, resumo financeiro com sinal/saldo
 * em destaque, cláusula de responsabilidade e campos de assinatura) e
 * devolve o documento pronto, sem salvar — generateContractPDF() e
 * getContractPdfBlobUrl() reusam este mesmo doc em vez de duplicar o layout
 * para o preview. Documento separado de generateThermalPDF (recibo térmico
 * 80mm) — propósito e layout diferentes, não vale reaproveitar a mesma função.
 */
function buildContractDoc(
  order: ServiceOrder,
  organizationName: string = 'Meu Atelier',
  orgData?: OrganizationData,
  clausulaTexto?: string | null,
) {
  order = normalizeOrder(order)
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const width = doc.internal.pageSize.width
  const margin = 18
  const contentWidth = width - margin * 2
  let y = margin

  // Cabeçalho
  if (orgData?.logo_data_url) {
    try {
      const props = doc.getImageProperties(orgData.logo_data_url)
      const maxSize = 18
      const scale = Math.min(maxSize / props.width, maxSize / props.height)
      doc.addImage(orgData.logo_data_url, props.fileType, margin, y, props.width * scale, props.height * scale)
    } catch {
      // logo inválida/corrompida — segue sem ela
    }
  }
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(16)
  doc.text(organizationName, width / 2, y + 6, { align: 'center' })
  doc.setFontSize(11)
  doc.setFont('helvetica', 'normal')
  doc.text('Contrato de Prestação de Serviço', width / 2, y + 13, { align: 'center' })
  y += 22
  doc.setLineWidth(0.4)
  doc.line(margin, y, width - margin, y)
  y += 8

  // Dados da ordem e da cliente
  doc.setFontSize(10)
  doc.setFont('helvetica', 'bold')
  doc.text(`Ordem de Serviço ${numeroOS(order.numero)}`, margin, y)
  doc.setFont('helvetica', 'normal')
  doc.text(`Data: ${formatDateOnly(order.data_abertura) || new Date(order.data_abertura).toLocaleDateString('pt-BR')}`, width - margin, y, { align: 'right' })
  y += 7

  doc.setFont('helvetica', 'bold')
  doc.text('Cliente:', margin, y)
  doc.setFont('helvetica', 'normal')
  doc.text(order.client?.nome || 'Não informado', margin + 20, y)
  y += 6
  if (order.client?.telefone) {
    doc.setFont('helvetica', 'bold')
    doc.text('Telefone:', margin, y)
    doc.setFont('helvetica', 'normal')
    doc.text(order.client.telefone, margin + 20, y)
    y += 6
  }
  if (order.client?.email) {
    doc.setFont('helvetica', 'bold')
    doc.text('E-mail:', margin, y)
    doc.setFont('helvetica', 'normal')
    doc.text(order.client.email, margin + 20, y)
    y += 6
  }
  const prazo = formatDateOnly(order.data_prevista)
  if (prazo) {
    doc.setFont('helvetica', 'bold')
    doc.text('Previsão de entrega:', margin, y)
    doc.setFont('helvetica', 'normal')
    doc.text(order.hora_retirada ? `${prazo} às ${order.hora_retirada}` : prazo, margin + 38, y)
    y += 6
  }
  y += 4

  // Itens
  const items = order.items ?? []
  autoTable(doc, {
    startY: y,
    head: [['Serviço', 'Qtd.', 'Valor Unit.', 'Valor Total']],
    body: items.length
      ? items.map(i => [i.service_nome, String(i.quantidade), brl(i.valor_unitario), brl(i.valor_total)])
      : [['Nenhum item cadastrado nesta ordem', '', '', '']],
    styles: { fontSize: 9, cellPadding: 3 },
    headStyles: { fillColor: [44, 24, 16] },
    margin: { left: margin, right: margin },
  })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = (doc as any).lastAutoTable.finalY + 8

  // Resumo financeiro — sinal pago e saldo a pagar em destaque
  const saldo = order.valor_total - order.valor_pago
  doc.setFillColor(247, 240, 230)
  doc.rect(margin, y, contentWidth, order.valor_entrada > 0 ? 28 : 20, 'F')
  let fy = y + 7
  doc.setFontSize(10)
  doc.setFont('helvetica', 'bold')
  doc.text('Valor total:', margin + 4, fy)
  doc.setFont('helvetica', 'normal')
  doc.text(brl(order.valor_total), width - margin - 4, fy, { align: 'right' })
  fy += 7
  if (order.valor_entrada > 0) {
    doc.setFont('helvetica', 'bold')
    doc.text('Sinal pago:', margin + 4, fy)
    doc.setFont('helvetica', 'normal')
    doc.text(brl(order.valor_entrada), width - margin - 4, fy, { align: 'right' })
    fy += 7
  }
  doc.setFont('helvetica', 'bold')
  doc.text('Saldo a pagar na entrega:', margin + 4, fy)
  doc.text(brl(Math.max(saldo, 0)), width - margin - 4, fy, { align: 'right' })
  y += (order.valor_entrada > 0 ? 28 : 20) + 10

  // Cláusula de responsabilidade
  doc.setFontSize(9)
  doc.setFont('helvetica', 'normal')
  const clausula = clausulaTexto?.trim() || CLAUSULA_CONTRATO_PADRAO
  const clausulaLines = doc.splitTextToSize(clausula, contentWidth)
  doc.text(clausulaLines, margin, y)
  y += clausulaLines.length * 4.5 + 20

  // Garante espaço para as assinaturas, senão começa página nova
  if (y > doc.internal.pageSize.height - 40) {
    doc.addPage()
    y = margin
  }

  // Assinaturas
  const colWidth = (contentWidth - 10) / 2
  doc.setLineWidth(0.3)
  doc.line(margin, y, margin + colWidth, y)
  doc.line(margin + colWidth + 10, y, width - margin, y)
  y += 5
  doc.setFontSize(9)
  doc.text('Assinatura do Ateliê', margin + colWidth / 2, y, { align: 'center' })
  doc.text('Assinatura da Cliente', margin + colWidth + 10 + colWidth / 2, y, { align: 'center' })

  return { doc, filename: `contrato-${numeroOS(order.numero).replace('#', '')}.pdf` }
}

/** Gera e baixa o contrato diretamente — usado quando não há preview. */
export function generateContractPDF(
  order: ServiceOrder,
  organizationName?: string,
  orgData?: OrganizationData,
  clausulaTexto?: string | null,
) {
  const { doc, filename } = buildContractDoc(order, organizationName, orgData, clausulaTexto)
  doc.save(filename)
}

/**
 * Monta o contrato e devolve uma blob: URL para exibir num <iframe>/preview,
 * junto do nome de arquivo sugerido para quando o usuário clicar em Baixar.
 * Quem chama é responsável por revogar a URL (URL.revokeObjectURL) ao fechar
 * o preview, para não vazar memória.
 */
export function getContractPdfPreview(
  order: ServiceOrder,
  organizationName?: string,
  orgData?: OrganizationData,
  clausulaTexto?: string | null,
) {
  const { doc, filename } = buildContractDoc(order, organizationName, orgData, clausulaTexto)
  const blobUrl = doc.output('bloburl') as unknown as string
  return { blobUrl, filename }
}
