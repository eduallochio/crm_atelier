'use client'

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { getErrorMessage } from '@/lib/utils/error-message'

export interface NpsStatus {
  eligible: boolean
  response: { score: number | null; comment: string | null; created_at: string } | null
}

export function useNpsStatus() {
  return useQuery({
    queryKey: ['nps-status'],
    queryFn: async () => {
      const res = await fetch('/api/nps')
      if (res.status === 401) return null
      if (!res.ok) throw new Error('Erro ao buscar status da avaliação')
      return res.json() as Promise<NpsStatus>
    },
    retry: false,
  })
}

export function useSubmitNps() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (input: { score?: number; comment?: string; dismissed?: boolean }) => {
      const res = await fetch('/api/nps', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error || 'Erro ao enviar avaliação')
      }
      return res.json()
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['nps-status'] })
      if (!variables.dismissed) toast.success('Obrigado por avaliar o sistema!')
    },
    onError: (error: Error) => {
      toast.error(getErrorMessage(error))
    },
  })
}
