// Funções puras de agregação para os Relatórios de Desempenho do Negócio.
// Recebem rows já carregadas do banco (sem acesso a DB aqui) — fáceis de testar
// e reutilizar tanto na API route quanto, se precisar, em outro lugar.

export interface ServiceProfitRow {
  serviceId: string
  nome: string
  custoMateriais: number | null
  quantidadeVendida: number
  receitaTotal: number
}

export interface ServiceProfitResult {
  serviceId: string
  nome: string
  quantidadeVendida: number
  receitaTotal: number
  precoMedio: number
  custoMateriais: number
  margemValor: number
  margemPercentual: number | null // null quando não há receita (divisão por zero)
}

export function calcularLucroPorServico(rows: ServiceProfitRow[]): ServiceProfitResult[] {
  return rows
    .map((r) => {
      const precoMedio = r.quantidadeVendida > 0 ? r.receitaTotal / r.quantidadeVendida : 0
      const custo = r.custoMateriais ?? 0
      const custoTotal = custo * r.quantidadeVendida
      const margemValor = r.receitaTotal - custoTotal
      const margemPercentual = r.receitaTotal > 0 ? (margemValor / r.receitaTotal) * 100 : null
      return {
        serviceId: r.serviceId,
        nome: r.nome,
        quantidadeVendida: r.quantidadeVendida,
        receitaTotal: r.receitaTotal,
        precoMedio,
        custoMateriais: custo,
        margemValor,
        margemPercentual,
      }
    })
    .sort((a, b) => (a.margemPercentual ?? 0) - (b.margemPercentual ?? 0)) // pior margem primeiro, pra chamar atenção
}

export interface ClientOrderRow {
  clientId: string
  nome: string
  valorTotal: number
  dataAbertura: Date | string
}

export interface ClientRankingResult {
  clientId: string
  nome: string
  totalOrdens: number
  valorTotalGasto: number
  ticketMedio: number
  ultimaCompra: string
}

export function calcularRankingClientes(rows: ClientOrderRow[]): ClientRankingResult[] {
  const porCliente = new Map<string, { nome: string; total: number; valor: number; ultima: string }>()

  for (const row of rows) {
    const data = typeof row.dataAbertura === 'string' ? row.dataAbertura : row.dataAbertura.toISOString()
    const atual = porCliente.get(row.clientId)
    if (!atual) {
      porCliente.set(row.clientId, { nome: row.nome, total: 1, valor: row.valorTotal, ultima: data })
    } else {
      atual.total += 1
      atual.valor += row.valorTotal
      if (data > atual.ultima) atual.ultima = data
    }
  }

  return Array.from(porCliente.entries())
    .map(([clientId, v]) => ({
      clientId,
      nome: v.nome,
      totalOrdens: v.total,
      valorTotalGasto: v.valor,
      ticketMedio: v.valor / v.total,
      ultimaCompra: v.ultima,
    }))
    .sort((a, b) => b.valorTotalGasto - a.valorTotalGasto)
}

export interface PeriodTransactionRow {
  tipo: string // 'entrada' | 'saida' (valores reais de org_transactions.tipo)
  valor: number
  dataTransacao: string // YYYY-MM-DD
}

export interface PeriodResult {
  mes: string // YYYY-MM
  receita: number
  despesa: number
  saldo: number
}

export function calcularFaturamentoPorPeriodo(rows: PeriodTransactionRow[], meses = 12): PeriodResult[] {
  const porMes = new Map<string, { receita: number; despesa: number }>()

  for (const row of rows) {
    const mes = row.dataTransacao.slice(0, 7) // YYYY-MM
    const atual = porMes.get(mes) ?? { receita: 0, despesa: 0 }
    if (row.tipo === 'entrada') atual.receita += row.valor
    else if (row.tipo === 'saida') atual.despesa += row.valor
    porMes.set(mes, atual)
  }

  const hoje = new Date()
  const resultado: PeriodResult[] = []
  for (let i = meses - 1; i >= 0; i--) {
    const d = new Date(hoje.getFullYear(), hoje.getMonth() - i, 1)
    const chave = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    const dados = porMes.get(chave) ?? { receita: 0, despesa: 0 }
    resultado.push({ mes: chave, receita: dados.receita, despesa: dados.despesa, saldo: dados.receita - dados.despesa })
  }
  return resultado
}

export interface CategoryRevenueRow {
  categoria: string | null
  quantidade: number
  receitaTotal: number
}

export interface CategoryRevenueResult {
  categoria: string
  quantidade: number
  receitaTotal: number
  percentualDoTotal: number
}

export function calcularReceitaPorCategoria(rows: CategoryRevenueRow[]): CategoryRevenueResult[] {
  const totalGeral = rows.reduce((s, r) => s + r.receitaTotal, 0)
  return rows
    .map((r) => ({
      categoria: r.categoria || 'Sem categoria',
      quantidade: r.quantidade,
      receitaTotal: r.receitaTotal,
      percentualDoTotal: totalGeral > 0 ? (r.receitaTotal / totalGeral) * 100 : 0,
    }))
    .sort((a, b) => b.receitaTotal - a.receitaTotal)
}
