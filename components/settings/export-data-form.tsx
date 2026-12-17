'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Download, Loader2, ShieldAlert } from 'lucide-react'
import * as XLSX from 'xlsx'

interface ExportPayload {
  clients: Record<string, unknown>[]
  services: Record<string, unknown>[]
  serviceOrders: Record<string, unknown>[]
  serviceOrderItems: Record<string, unknown>[]
  transactions: Record<string, unknown>[]
  receivables: Record<string, unknown>[]
  payables: Record<string, unknown>[]
  suppliers: Record<string, unknown>[]
  products: Record<string, unknown>[]
  stockEntries: Record<string, unknown>[]
  stockEntryItems: Record<string, unknown>[]
  stockExits: Record<string, unknown>[]
  stockExitItems: Record<string, unknown>[]
  cashierSessions: Record<string, unknown>[]
  cashierMovements: Record<string, unknown>[]
}

const ABAS: { key: keyof ExportPayload; nome: string }[] = [
  { key: 'clients', nome: 'Clientes' },
  { key: 'services', nome: 'Serviços' },
  { key: 'serviceOrders', nome: 'Ordens de Serviço' },
  { key: 'serviceOrderItems', nome: 'Itens das Ordens' },
  { key: 'transactions', nome: 'Financeiro - Transações' },
  { key: 'receivables', nome: 'Financeiro - A Receber' },
  { key: 'payables', nome: 'Financeiro - A Pagar' },
  { key: 'suppliers', nome: 'Fornecedores' },
  { key: 'products', nome: 'Estoque - Produtos' },
  { key: 'stockEntries', nome: 'Estoque - Entradas' },
  { key: 'stockEntryItems', nome: 'Estoque - Itens de Entrada' },
  { key: 'stockExits', nome: 'Estoque - Saídas' },
  { key: 'stockExitItems', nome: 'Estoque - Itens de Saída' },
  { key: 'cashierSessions', nome: 'Caixa - Sessões' },
  { key: 'cashierMovements', nome: 'Caixa - Movimentações' },
]

// Formata cada linha pra ficar legível na planilha: numeric do Drizzle vem
// como string (sempre converter pra número) e datas/timestamps ISO viram
// data/hora no formato pt-BR em vez do texto cru.
function formatarLinha(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(row)) {
    if (value == null) {
      out[key] = ''
    } else if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value)) {
      out[key] = new Date(value).toLocaleString('pt-BR')
    } else if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      out[key] = new Date(value + 'T00:00:00').toLocaleDateString('pt-BR')
    } else if (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value)) {
      out[key] = Number(value)
    } else if (typeof value === 'object') {
      out[key] = JSON.stringify(value)
    } else {
      out[key] = value
    }
  }
  return out
}

export function ExportDataForm() {
  const [isExporting, setIsExporting] = useState(false)

  const { data: me } = useQuery({
    queryKey: ['me'],
    queryFn: async () => { const r = await fetch('/api/me'); return r.ok ? r.json() : null },
  })

  const handleExport = async () => {
    setIsExporting(true)
    try {
      const res = await fetch('/api/export/full')
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.error || 'Falha ao exportar dados')
      }
      const data: ExportPayload = await res.json()

      const wb = XLSX.utils.book_new()
      for (const aba of ABAS) {
        const rows = data[aba.key] ?? []
        const ws = XLSX.utils.json_to_sheet(rows.length ? rows.map(formatarLinha) : [{}])
        XLSX.utils.book_append_sheet(wb, ws, aba.nome.slice(0, 31)) // limite de 31 caracteres do Excel
      }

      XLSX.writeFile(wb, `backup-meu-atelier-${new Date().toISOString().split('T')[0]}.xlsx`)
      toast.success('Backup gerado com sucesso!')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Erro ao exportar dados')
    } finally {
      setIsExporting(false)
    }
  }

  if (me && !me.isOwner) {
    return (
      <Card className="p-6">
        <div className="flex items-start gap-3 text-sm text-muted-foreground">
          <ShieldAlert className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          <p>Apenas o proprietário da conta pode baixar o backup completo dos dados.</p>
        </div>
      </Card>
    )
  }

  return (
    <Card className="p-6 space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-foreground mb-2">O que vem no backup</h3>
        <p className="text-sm text-muted-foreground leading-relaxed">
          Um único arquivo Excel com uma aba para cada módulo: clientes, serviços, ordens de serviço,
          financeiro (transações, contas a pagar e a receber), fornecedores, estoque (produtos, entradas
          e saídas) e caixa (sessões e movimentações). Use para guardar uma cópia de segurança ou levar
          seus dados para outro lugar quando quiser.
        </p>
      </div>
      <Button onClick={handleExport} disabled={isExporting}>
        {isExporting ? (
          <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />Gerando backup...</>
        ) : (
          <><Download className="h-4 w-4" aria-hidden="true" />Baixar backup completo (Excel)</>
        )}
      </Button>
    </Card>
  )
}
