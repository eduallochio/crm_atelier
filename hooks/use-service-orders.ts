'use client'

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import type { ServiceOrder, ServiceOrderInput, ServiceOrderItem, ServiceOrderItemInput, ServiceOrderEmbalagem } from '@/lib/validations/service-order'
import { toast } from 'sonner'
import { getErrorMessage, isPlanLimitError } from '@/lib/utils/error-message'

export function useServiceOrders({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: ['service-orders'],
    queryFn: async () => {
      const res = await fetch('/api/orders')
      if (!res.ok) throw new Error('Erro ao buscar ordens de serviço')
      return res.json() as Promise<ServiceOrder[]>
    },
    enabled,
  })
}

export function useServiceOrder(id: string) {
  return useQuery({
    queryKey: ['service-order', id],
    queryFn: async () => {
      const res = await fetch(`/api/orders/${id}`)
      if (!res.ok) throw new Error('Erro ao buscar ordem de serviço')
      return res.json() as Promise<ServiceOrder>
    },
    enabled: !!id,
  })
}

export function useCreateServiceOrder() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (input: ServiceOrderInput) => {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) throw new Error(data?.error || 'Erro ao criar ordem de serviço')
      return data as ServiceOrder
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['service-orders'] })
      queryClient.invalidateQueries({ queryKey: ['plan-usage'] })
      toast.success('Ordem de serviço criada com sucesso!')
    },
    // Nota: embalagem/taxa de urgência são salvas em chamadas separadas
    // (useUpdateOrderEmbalagens/useUpdateOrderTaxaUrgencia) DEPOIS da OS
    // criada aqui — essas mutations já invalidam ['service-orders'] de
    // novo ao terminar, então o cache da lista fica correto no final.
    onError: (error: Error) => {
      if (isPlanLimitError(error)) {
        toast.error('Limite de ordens de serviço atingido no plano gratuito.', {
          action: { label: 'Fazer upgrade', onClick: () => window.location.href = '/configuracoes?tab=assinatura' },
          duration: 8000,
        })
      } else {
        toast.error(getErrorMessage(error))
      }
    },
  })
}

export function useUpdateServiceOrder() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ id, input }: { id: string; input: Partial<ServiceOrderInput> & { payment_action?: 'paid' | 'receivable' | 'undecided'; payment_date?: string; estornar_entrada?: boolean } }) => {
      const res = await fetch(`/api/orders/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) throw new Error(data?.error || 'Erro ao atualizar ordem de serviço')
      return data as ServiceOrder & { no_cashier_session?: boolean }
    },
    onSuccess: (data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['service-orders'] })
      queryClient.invalidateQueries({ queryKey: ['service-order', variables.id] })
      queryClient.invalidateQueries({ queryKey: ['receivables'] })
      queryClient.invalidateQueries({ queryKey: ['cashier-sessions'] })
      queryClient.invalidateQueries({ queryKey: ['cashier-movements'] })
      queryClient.invalidateQueries({ queryKey: ['active-cashier-session'] })
      queryClient.invalidateQueries({ queryKey: ['financial-stats'] })
      queryClient.invalidateQueries({ queryKey: ['transactions'] })
      queryClient.invalidateQueries({ queryKey: ['orders-unlaunched'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
      if (data?.status === 'concluido') {
        queryClient.invalidateQueries({ queryKey: ['products'] })
        queryClient.invalidateQueries({ queryKey: ['stock-exits'] })
      }
      toast.success('Ordem de serviço atualizada com sucesso!')
    },
    onError: (error: Error) => {
      toast.error(getErrorMessage(error))
    },
  })
}

/** Substitui os itens/serviços de uma OS já lançada e recalcula o valor_total. */
export function useUpdateOrderItems() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ id, items, desconto_valor, desconto_percentual }: {
      id: string
      items: ServiceOrderItemInput[]
      desconto_valor?: number
      desconto_percentual?: number
    }) => {
      const res = await fetch(`/api/orders/${id}/items`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items, desconto_valor, desconto_percentual }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) throw new Error(data?.error || 'Erro ao atualizar itens da ordem de serviço')
      return data as { valor_total: number; desconto_valor: number; desconto_percentual: number; status_pagamento: string; items: ServiceOrderItem[] }
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['service-orders'] })
      queryClient.invalidateQueries({ queryKey: ['service-order', variables.id] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
      toast.success('Itens da ordem de serviço atualizados!')
    },
    onError: (error: Error) => {
      toast.error(getErrorMessage(error))
    },
  })
}

export function useRegisterOrderPayment() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ id, valor, payment_method_id, observacoes }: {
      id: string
      valor: number
      payment_method_id?: string
      observacoes?: string
    }) => {
      const res = await fetch(`/api/orders/${id}/payment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ valor, payment_method_id, observacoes }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) throw new Error(data?.error || 'Erro ao registrar pagamento')
      return data as { id: string; valor_pago: number; status_pagamento: string }
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['service-orders'] })
      queryClient.invalidateQueries({ queryKey: ['service-order', variables.id] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
      queryClient.invalidateQueries({ queryKey: ['cashier-sessions'] })
      queryClient.invalidateQueries({ queryKey: ['cashier-movements'] })
      queryClient.invalidateQueries({ queryKey: ['transactions'] })
      toast.success('Pagamento registrado!')
    },
    onError: (error: Error) => {
      toast.error(getErrorMessage(error))
    },
  })
}

/**
 * Substitui as embalagens de uma OS já lançada. Se embalagem_soma_total
 * estiver ligado, o backend recalcula valor_total — ver PUT
 * /api/orders/[id]/embalagens.
 */
export function useUpdateOrderEmbalagens() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ id, embalagens }: {
      id: string
      embalagens: Array<{ product_id?: string | null; nome: string; quantidade: number; unidade?: string }>
      /** true durante a criação da OS — evita toast "Embalagem atualizada!" soando como edição de uma ordem já existente */
      silent?: boolean
    }) => {
      const res = await fetch(`/api/orders/${id}/embalagens`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ embalagens }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) throw new Error(data?.error || 'Erro ao atualizar embalagem da ordem de serviço')
      return data as ServiceOrderEmbalagem[]
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['service-orders'] })
      queryClient.invalidateQueries({ queryKey: ['service-order', variables.id] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
      if (!variables.silent) toast.success('Embalagem da ordem de serviço atualizada!')
    },
    onError: (error: Error, variables) => {
      if (!variables.silent) toast.error(getErrorMessage(error))
    },
  })
}

/**
 * Define/remove a taxa de urgência de uma OS já lançada. Se ativa, o
 * backend recalcula valor_total — ver PUT /api/orders/[id]/taxa-urgencia.
 */
export function useUpdateOrderTaxaUrgencia() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ id, ativa, tipo, percentual, valor, silent }: {
      id: string
      ativa: boolean
      tipo?: 'percentual' | 'valor'
      percentual?: number
      valor?: number
      /** true durante a criação da OS — evita toast de erro duplicado (o caller já trata) */
      silent?: boolean
    }) => {
      const res = await fetch(`/api/orders/${id}/taxa-urgencia`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ativa, tipo, percentual, valor }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) throw new Error(data?.error || 'Erro ao atualizar taxa de urgência da ordem de serviço')
      return data as { taxa_urgencia_tipo: string | null; taxa_urgencia_percentual: number | null; taxa_urgencia_valor: number | null; valor_total: number }
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['service-orders'] })
      queryClient.invalidateQueries({ queryKey: ['service-order', variables.id] })
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] })
    },
    onError: (error: Error, variables) => {
      if (!variables.silent) toast.error(getErrorMessage(error))
    },
  })
}

export function useDeleteServiceOrder() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/orders/${id}`, { method: 'DELETE' })
      if (!res.ok && res.status !== 204) {
        const data = await res.json()
        throw new Error(data.error || 'Erro ao remover ordem de serviço')
      }
    },
    onSuccess: (_data, id) => {
      queryClient.invalidateQueries({ queryKey: ['service-orders'] })
      queryClient.removeQueries({ queryKey: ['service-order', id] })
      queryClient.invalidateQueries({ queryKey: ['plan-usage'] })
      toast.success('Ordem de serviço removida com sucesso!')
    },
    onError: (error: Error) => {
      toast.error(getErrorMessage(error))
    },
  })
}
