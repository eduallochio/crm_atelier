'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { getErrorMessage } from '@/lib/utils/error-message'
import type { ResetModule } from '@/lib/data-reset-shared'
import { MODULE_LABELS } from '@/lib/data-reset-shared'

export function useResetOrganizationData() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (modules: ResetModule[]) => {
      const res = await fetch('/api/organizations/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ modules }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Erro ao resetar dados')
      return data as { expandedModules: ResetModule[] }
    },
    onSuccess: (data) => {
      // Reset afeta dashboard, listas, gráficos e contadores ao mesmo
      // tempo — invalidar query por query deixaria algo defasado na tela.
      queryClient.clear()
      const labels = data.expandedModules.map((m) => MODULE_LABELS[m]).join(', ')
      toast.success(`Dados apagados: ${labels}`)
    },
    onError: (error: Error) => {
      toast.error(getErrorMessage(error))
    },
  })
}
