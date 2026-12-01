'use client'

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { getErrorMessage } from '@/lib/utils/error-message'

export interface MyTestimonial {
  text: string
  status: 'pending' | 'approved' | 'rejected'
  created_at: string
}

export function useMyTestimonial() {
  return useQuery({
    queryKey: ['my-testimonial'],
    queryFn: async () => {
      const res = await fetch('/api/testimonials')
      if (res.status === 401) return null
      if (!res.ok) throw new Error('Erro ao buscar depoimento')
      return res.json() as Promise<MyTestimonial | null>
    },
    retry: false,
  })
}

export function useSubmitTestimonial() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (text: string) => {
      const res = await fetch('/api/testimonials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error || 'Erro ao enviar depoimento')
      }
      return res.json()
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['my-testimonial'] })
      toast.success('Depoimento enviado! Ele vai aparecer no site após aprovação.')
    },
    onError: (error: Error) => {
      toast.error(getErrorMessage(error))
    },
  })
}
