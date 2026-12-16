'use client'

import { useQuery } from '@tanstack/react-query'
import type {
  ServiceProfitResult,
  ClientRankingResult,
  PeriodResult,
  CategoryRevenueResult,
} from '@/lib/reports'

export type BusinessReportType = 'lucro-servico' | 'ranking-clientes' | 'faturamento-periodo' | 'receita-categoria'

interface ReportDataMap {
  'lucro-servico': ServiceProfitResult[]
  'ranking-clientes': ClientRankingResult[]
  'faturamento-periodo': PeriodResult[]
  'receita-categoria': CategoryRevenueResult[]
}

export function useBusinessReport<T extends BusinessReportType>(type: T) {
  return useQuery<ReportDataMap[T]>({
    queryKey: ['business-report', type],
    queryFn: async () => {
      const res = await fetch(`/api/reports/business?type=${type}`)
      if (!res.ok) throw new Error('Erro ao buscar relatório')
      const json = await res.json()
      return json.data
    },
  })
}
