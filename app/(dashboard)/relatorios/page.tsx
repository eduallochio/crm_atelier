'use client'

import { useMemo, useState } from 'react'
import {
  AlertTriangle, FileDown, FileSpreadsheet, TrendingUp, Users, Scissors, CalendarRange, PieChart,
} from 'lucide-react'
import { Header } from '@/components/layouts/header'
import { HelpSectionLink } from '@/components/layouts/help-section-link'
import { MASTER_DETAIL_CSS } from '@/components/dashboard/master-detail-css'
import { FIN_CSS } from '@/components/financeiro/finance-ui'
import { usePlanUsage } from '@/hooks/use-plan-usage'
import { UpgradePrompt } from '@/components/upgrade-prompt'
import { useBusinessReport, type BusinessReportType } from '@/hooks/use-business-reports'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import * as XLSX from 'xlsx'

// ─── Helpers ───────────────────────────────────────────────────────────────────
const fmt = (n: number) => `R$ ${n.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
const fmtPct = (n: number | null) => (n == null ? '—' : `${n.toFixed(1)}%`)
const today = () => new Date().toLocaleDateString('pt-BR')
const filename = (base: string, ext: string) =>
  `${base}-${new Date().toISOString().split('T')[0]}.${ext}`
const mesLabel = (ym: string) => {
  const [ano, mes] = ym.split('-')
  const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']
  return `${MESES[Number(mes) - 1]}/${ano.slice(2)}`
}

// Mesmo padrão de card selecionável usado em /estoque/relatorios (.rel-card lá vive em STOCK_CSS)
const REPORTS_CSS = `
.rel-card.is-on { border-color: #C8714A; box-shadow: inset 0 0 0 1px #C8714A; }
.rel-card:focus-visible { outline: 2px solid #C8714A; outline-offset: 2px; }
`

function pdfHeader(doc: jsPDF, title: string, subtitle?: string) {
  const w = doc.internal.pageSize.width
  doc.setFillColor(44, 24, 16)
  doc.rect(0, 0, w, 28, 'F')
  doc.setFontSize(14)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(255, 255, 255)
  doc.text('Meu Atelier', 14, 12)
  doc.setFontSize(10)
  doc.setFont('helvetica', 'normal')
  doc.text(title, 14, 21)
  if (subtitle) {
    doc.setFontSize(8)
    doc.text(subtitle, w - 14, 21, { align: 'right' })
  }
  doc.setTextColor(0, 0, 0)
  return 36
}

interface ReportCard {
  id: BusinessReportType
  icon: React.ElementType
  title: string
  description: string
}

const REPORTS: ReportCard[] = [
  {
    id: 'lucro-servico',
    icon: Scissors,
    title: 'Lucro por Serviço',
    description: 'Receita, custo de materiais e margem de cada serviço vendido.',
  },
  {
    id: 'ranking-clientes',
    icon: Users,
    title: 'Ranking de Clientes',
    description: 'Quem mais compra, ticket médio e data da última compra.',
  },
  {
    id: 'faturamento-periodo',
    icon: CalendarRange,
    title: 'Faturamento por Período',
    description: 'Receita e despesa mês a mês nos últimos 12 meses.',
  },
  {
    id: 'receita-categoria',
    icon: PieChart,
    title: 'Receita por Categoria',
    description: 'Quanto cada categoria de serviço representa do faturamento.',
  },
]

export default function RelatoriosPage() {
  const { data: planData, isLoading: planLoading } = usePlanUsage()
  const [selected, setSelected] = useState<BusinessReportType>('lucro-servico')

  const isFree = planData?.plan === 'free'

  const { data: lucroServico = [] } = useBusinessReport('lucro-servico')
  const { data: rankingClientes = [] } = useBusinessReport('ranking-clientes')
  const { data: faturamentoPeriodo = [] } = useBusinessReport('faturamento-periodo')
  const { data: receitaCategoria = [] } = useBusinessReport('receita-categoria')

  const previewData = useMemo(() => {
    if (selected === 'lucro-servico') return lucroServico
    if (selected === 'ranking-clientes') return rankingClientes
    if (selected === 'faturamento-periodo') return faturamentoPeriodo
    return receitaCategoria
  }, [selected, lucroServico, rankingClientes, faturamentoPeriodo, receitaCategoria])

  // ─── Exportar PDF ────────────────────────────────────────────────────────────
  const exportPDF = () => {
    const doc = new jsPDF({ orientation: 'landscape' })
    const report = REPORTS.find(r => r.id === selected)!
    const y = pdfHeader(doc, report.title, `Gerado em ${today()}`)

    if (selected === 'lucro-servico') {
      autoTable(doc, {
        startY: y,
        head: [['Serviço', 'Qtd. Vendida', 'Preço Médio', 'Custo Materiais', 'Receita Total', 'Margem R$', 'Margem %']],
        body: lucroServico.map(r => [
          r.nome, r.quantidadeVendida, fmt(r.precoMedio), fmt(r.custoMateriais), fmt(r.receitaTotal), fmt(r.margemValor), fmtPct(r.margemPercentual),
        ]),
        styles: { fontSize: 8, cellPadding: 3 },
        headStyles: { fillColor: [44, 24, 16] },
        didParseCell(data) {
          if (data.column.index === 6 && typeof data.cell.raw === 'string' && data.cell.raw !== '—' && parseFloat(data.cell.raw) < 20) {
            data.cell.styles.textColor = [220, 38, 38]
            data.cell.styles.fontStyle = 'bold'
          }
        },
      })
    }

    if (selected === 'ranking-clientes') {
      autoTable(doc, {
        startY: y,
        head: [['Cliente', 'Nº de OS', 'Total Gasto', 'Ticket Médio', 'Última Compra']],
        body: rankingClientes.map(r => [
          r.nome, r.totalOrdens, fmt(r.valorTotalGasto), fmt(r.ticketMedio), new Date(r.ultimaCompra).toLocaleDateString('pt-BR'),
        ]),
        styles: { fontSize: 8, cellPadding: 3 },
        headStyles: { fillColor: [44, 24, 16] },
      })
    }

    if (selected === 'faturamento-periodo') {
      autoTable(doc, {
        startY: y,
        head: [['Mês', 'Receita', 'Despesa', 'Saldo']],
        body: faturamentoPeriodo.map(r => [mesLabel(r.mes), fmt(r.receita), fmt(r.despesa), fmt(r.saldo)]),
        styles: { fontSize: 8, cellPadding: 3 },
        headStyles: { fillColor: [44, 24, 16] },
      })
    }

    if (selected === 'receita-categoria') {
      autoTable(doc, {
        startY: y,
        head: [['Categoria', 'Qtd. Vendida', 'Receita Total', '% do Total']],
        body: receitaCategoria.map(r => [r.categoria, r.quantidade, fmt(r.receitaTotal), `${r.percentualDoTotal.toFixed(1)}%`]),
        styles: { fontSize: 8, cellPadding: 3 },
        headStyles: { fillColor: [44, 24, 16] },
      })
    }

    doc.save(filename(`relatorio-${selected}`, 'pdf'))
  }

  // ─── Exportar Excel ──────────────────────────────────────────────────────────
  const exportExcel = () => {
    const wb = XLSX.utils.book_new()

    if (selected === 'lucro-servico') {
      const rows = lucroServico.map(r => ({
        Serviço: r.nome,
        'Qtd. Vendida': r.quantidadeVendida,
        'Preço Médio (R$)': parseFloat(r.precoMedio.toFixed(2)),
        'Custo Materiais (R$)': parseFloat(r.custoMateriais.toFixed(2)),
        'Receita Total (R$)': parseFloat(r.receitaTotal.toFixed(2)),
        'Margem (R$)': parseFloat(r.margemValor.toFixed(2)),
        'Margem (%)': r.margemPercentual != null ? parseFloat(r.margemPercentual.toFixed(1)) : '',
      }))
      const ws = XLSX.utils.json_to_sheet(rows)
      ws['!cols'] = [{ wch: 30 }, { wch: 12 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 14 }, { wch: 12 }]
      XLSX.utils.book_append_sheet(wb, ws, 'Lucro por Serviço')
    }

    if (selected === 'ranking-clientes') {
      const rows = rankingClientes.map(r => ({
        Cliente: r.nome,
        'Nº de OS': r.totalOrdens,
        'Total Gasto (R$)': parseFloat(r.valorTotalGasto.toFixed(2)),
        'Ticket Médio (R$)': parseFloat(r.ticketMedio.toFixed(2)),
        'Última Compra': new Date(r.ultimaCompra).toLocaleDateString('pt-BR'),
      }))
      const ws = XLSX.utils.json_to_sheet(rows)
      ws['!cols'] = [{ wch: 30 }, { wch: 10 }, { wch: 16 }, { wch: 16 }, { wch: 14 }]
      XLSX.utils.book_append_sheet(wb, ws, 'Ranking de Clientes')
    }

    if (selected === 'faturamento-periodo') {
      const rows = faturamentoPeriodo.map(r => ({
        Mês: mesLabel(r.mes),
        'Receita (R$)': parseFloat(r.receita.toFixed(2)),
        'Despesa (R$)': parseFloat(r.despesa.toFixed(2)),
        'Saldo (R$)': parseFloat(r.saldo.toFixed(2)),
      }))
      const ws = XLSX.utils.json_to_sheet(rows)
      ws['!cols'] = [{ wch: 10 }, { wch: 14 }, { wch: 14 }, { wch: 14 }]
      XLSX.utils.book_append_sheet(wb, ws, 'Faturamento por Período')
    }

    if (selected === 'receita-categoria') {
      const rows = receitaCategoria.map(r => ({
        Categoria: r.categoria,
        'Qtd. Vendida': r.quantidade,
        'Receita Total (R$)': parseFloat(r.receitaTotal.toFixed(2)),
        '% do Total': parseFloat(r.percentualDoTotal.toFixed(1)),
      }))
      const ws = XLSX.utils.json_to_sheet(rows)
      ws['!cols'] = [{ wch: 25 }, { wch: 12 }, { wch: 16 }, { wch: 12 }]
      XLSX.utils.book_append_sheet(wb, ws, 'Receita por Categoria')
    }

    XLSX.writeFile(wb, filename(`relatorio-${selected}`, 'xlsx'))
  }

  if (planLoading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  if (isFree) return <UpgradePrompt message="Os relatórios de desempenho estão disponíveis a partir do plano Pro." />

  const activeReport = REPORTS.find(r => r.id === selected)!

  return (
    <div>
      <style>{MASTER_DETAIL_CSS + FIN_CSS + REPORTS_CSS}</style>
      <Header
        title="Relatórios"
        description="Entenda o desempenho do seu negócio"
        action={<HelpSectionLink section="relatorios" />}
      />
      <div className="space-y-5 p-3 sm:p-6">
        {/* Exportar — ação principal da tela, por isso fica numa barra própria
            (fora do Header, que não tem espaço pra 2 botões + HelpSectionLink
            no mobile) e visível em qualquer largura, diferente do padrão de
            Estoque/Fluxo de Caixa onde exportar é secundário e some no celular */}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="cli-ghost" style={{ minHeight: 42 }} onClick={exportExcel} title="Exportar Excel" aria-label="Exportar Excel"><FileSpreadsheet className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />Excel</button>
          <button type="button" className="cli-ghost" style={{ minHeight: 42 }} onClick={exportPDF} title="Exportar PDF" aria-label="Exportar PDF"><FileDown className="h-4 w-4 text-red-600 dark:text-red-400" aria-hidden="true" />PDF</button>
        </div>

        {/* Seleção de tipo de relatório */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4" role="group" aria-label="Tipo de relatório">
          {REPORTS.map(report => (
            <button
              key={report.id}
              type="button"
              aria-pressed={selected === report.id}
              onClick={() => setSelected(report.id)}
              className={`rel-card fin-card relative px-4 py-3.5 text-left transition-colors hover:border-[#D4A85A] ${selected === report.id ? 'is-on' : ''}`}
            >
              <div className="mb-2 flex items-center gap-2.5">
                <report.icon className="h-4 w-4 text-[#C8714A]" aria-hidden="true" />
                <p className="text-sm font-semibold text-foreground">{report.title}</p>
              </div>
              <p className="text-[12.5px] leading-relaxed text-muted-foreground">{report.description}</p>
            </button>
          ))}
        </div>

        {/* Sumário do relatório selecionado */}
        <div className="fin-card p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="fin-cap">Prévia</p>
              <h2 className="font-serif-display text-[28px] leading-tight text-foreground">{activeReport.title}</h2>
            </div>
            <span className="text-[13px] text-muted-foreground">{previewData.length} {previewData.length === 1 ? 'registro' : 'registros'}</span>
          </div>

          <div className="overflow-x-auto rounded-lg border border-border">
            {selected === 'lucro-servico' && <LucroServicoTable rows={lucroServico} />}
            {selected === 'ranking-clientes' && <RankingClientesTable rows={rankingClientes} />}
            {selected === 'faturamento-periodo' && <FaturamentoPeriodoTable rows={faturamentoPeriodo} />}
            {selected === 'receita-categoria' && <ReceitaCategoriaTable rows={receitaCategoria} />}
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Sub-componentes de tabelas ───────────────────────────────────────────────

function LucroServicoTable({ rows }: { rows: ReturnType<typeof useBusinessReport<'lucro-servico'>>['data'] }) {
  if (!rows || !rows.length) return (
    <div className="flex items-center justify-center py-12 text-muted-foreground text-sm">
      <Scissors className="h-8 w-8 mr-2 opacity-40" /> Nenhum serviço vendido ainda
    </div>
  )
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-dashed border-border text-[11px] font-semibold text-muted-foreground uppercase tracking-[0.12em]">
          <th className="text-left px-4 py-3">Serviço</th>
          <th className="text-right px-4 py-3">Qtd. Vendida</th>
          <th className="text-right px-4 py-3 hidden md:table-cell">Preço Médio</th>
          <th className="text-right px-4 py-3 hidden lg:table-cell">Custo Materiais</th>
          <th className="text-right px-4 py-3">Receita Total</th>
          <th className="text-right px-4 py-3">Margem</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => {
          const margemBaixa = r.margemPercentual != null && r.margemPercentual < 20
          const margemNegativa = r.margemPercentual != null && r.margemPercentual < 0
          return (
            <tr key={r.serviceId} className={`border-t border-border ${i % 2 ? 'bg-muted/10' : ''}`}>
              <td className="px-4 py-2.5 font-medium text-foreground">{r.nome}</td>
              <td className="px-4 py-2.5 text-right text-muted-foreground">{r.quantidadeVendida}</td>
              <td className="px-4 py-2.5 text-right text-muted-foreground hidden md:table-cell">{fmt(r.precoMedio)}</td>
              <td className="px-4 py-2.5 text-right text-muted-foreground hidden lg:table-cell">{fmt(r.custoMateriais)}</td>
              <td className="px-4 py-2.5 text-right font-medium text-foreground">{fmt(r.receitaTotal)}</td>
              <td className={`px-4 py-2.5 text-right font-semibold ${margemNegativa ? 'fin-late' : margemBaixa ? 'text-amber-600 dark:text-amber-400' : 'fin-pos'}`}>
                {margemNegativa && <AlertTriangle className="h-3 w-3 inline mr-1" />}
                {fmtPct(r.margemPercentual)}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function RankingClientesTable({ rows }: { rows: ReturnType<typeof useBusinessReport<'ranking-clientes'>>['data'] }) {
  if (!rows || !rows.length) return (
    <div className="flex items-center justify-center py-12 text-muted-foreground text-sm">
      <Users className="h-8 w-8 mr-2 opacity-40" /> Nenhuma ordem de serviço com cliente vinculado
    </div>
  )
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-dashed border-border text-[11px] font-semibold text-muted-foreground uppercase tracking-[0.12em]">
          <th className="text-left px-4 py-3">Cliente</th>
          <th className="text-right px-4 py-3">Nº de OS</th>
          <th className="text-right px-4 py-3">Total Gasto</th>
          <th className="text-right px-4 py-3 hidden md:table-cell">Ticket Médio</th>
          <th className="text-right px-4 py-3 hidden sm:table-cell">Última Compra</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r.clientId} className={`border-t border-border ${i % 2 ? 'bg-muted/10' : ''}`}>
            <td className="px-4 py-2.5 font-medium text-foreground">{r.nome}</td>
            <td className="px-4 py-2.5 text-right text-muted-foreground">{r.totalOrdens}</td>
            <td className="px-4 py-2.5 text-right font-medium text-foreground">{fmt(r.valorTotalGasto)}</td>
            <td className="px-4 py-2.5 text-right text-muted-foreground hidden md:table-cell">{fmt(r.ticketMedio)}</td>
            <td className="px-4 py-2.5 text-right text-muted-foreground hidden sm:table-cell">
              {new Date(r.ultimaCompra).toLocaleDateString('pt-BR')}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function FaturamentoPeriodoTable({ rows }: { rows: ReturnType<typeof useBusinessReport<'faturamento-periodo'>>['data'] }) {
  if (!rows || !rows.length) return (
    <div className="flex items-center justify-center py-12 text-muted-foreground text-sm">
      <CalendarRange className="h-8 w-8 mr-2 opacity-40" /> Sem transações registradas
    </div>
  )
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-dashed border-border text-[11px] font-semibold text-muted-foreground uppercase tracking-[0.12em]">
          <th className="text-left px-4 py-3">Mês</th>
          <th className="text-right px-4 py-3">Receita</th>
          <th className="text-right px-4 py-3">Despesa</th>
          <th className="text-right px-4 py-3">Saldo</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r.mes} className={`border-t border-border ${i % 2 ? 'bg-muted/10' : ''}`}>
            <td className="px-4 py-2.5 font-medium text-foreground">{mesLabel(r.mes)}</td>
            <td className="px-4 py-2.5 text-right fin-pos">{fmt(r.receita)}</td>
            <td className="px-4 py-2.5 text-right fin-late">{fmt(r.despesa)}</td>
            <td className={`px-4 py-2.5 text-right font-semibold ${r.saldo < 0 ? 'fin-late' : 'text-foreground'}`}>{fmt(r.saldo)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function ReceitaCategoriaTable({ rows }: { rows: ReturnType<typeof useBusinessReport<'receita-categoria'>>['data'] }) {
  if (!rows || !rows.length) return (
    <div className="flex items-center justify-center py-12 text-muted-foreground text-sm">
      <PieChart className="h-8 w-8 mr-2 opacity-40" /> Nenhum serviço vendido ainda
    </div>
  )
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-dashed border-border text-[11px] font-semibold text-muted-foreground uppercase tracking-[0.12em]">
          <th className="text-left px-4 py-3">Categoria</th>
          <th className="text-right px-4 py-3">Qtd. Vendida</th>
          <th className="text-right px-4 py-3">Receita Total</th>
          <th className="text-right px-4 py-3 hidden sm:table-cell">% do Total</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r.categoria} className={`border-t border-border ${i % 2 ? 'bg-muted/10' : ''}`}>
            <td className="px-4 py-2.5 font-medium text-foreground">{r.categoria}</td>
            <td className="px-4 py-2.5 text-right text-muted-foreground">{r.quantidade}</td>
            <td className="px-4 py-2.5 text-right font-medium text-foreground">{fmt(r.receitaTotal)}</td>
            <td className="px-4 py-2.5 text-right text-muted-foreground hidden sm:table-cell">{r.percentualDoTotal.toFixed(1)}%</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
