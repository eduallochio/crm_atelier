'use client'

import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { MessageCircle, Star, Check, X, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'

type NpsRow = {
  id: string
  organization_id: string | null
  organization_name: string | null
  user_id: string | null
  user_name: string | null
  score: number | null
  comment: string | null
  dismissed: boolean
  created_at: string
}

type TestimonialRow = {
  id: string
  organization_id: string | null
  organization_name: string | null
  user_id: string | null
  user_name: string | null
  text: string
  status: 'pending' | 'approved' | 'rejected'
  reviewed_at: string | null
  created_at: string
  manual_name: string | null
  manual_logo_url: string | null
}

const dateOf = (v: string) => format(new Date(v), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR })

export default function AdminFeedbackPage() {
  const qc = useQueryClient()
  const [tab, setTab] = useState<'nps' | 'testimonials'>('nps')

  const { data: nps = [], isLoading: npsLoading } = useQuery<NpsRow[]>({
    queryKey: ['admin-feedback-nps'],
    queryFn: async () => {
      const res = await fetch('/api/admin/feedback/nps')
      if (!res.ok) throw new Error('Erro ao buscar avaliações')
      return res.json()
    },
  })

  const { data: testimonials = [], isLoading: testimonialsLoading } = useQuery<TestimonialRow[]>({
    queryKey: ['admin-feedback-testimonials'],
    queryFn: async () => {
      const res = await fetch('/api/admin/feedback/testimonials')
      if (!res.ok) throw new Error('Erro ao buscar depoimentos')
      return res.json()
    },
  })

  const review = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: 'approved' | 'rejected' }) => {
      const res = await fetch(`/api/admin/feedback/testimonials/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      })
      if (!res.ok) throw new Error('Falha')
    },
    onSuccess: (_d, { status }) => {
      qc.invalidateQueries({ queryKey: ['admin-feedback-testimonials'] })
      toast.success(status === 'approved' ? 'Depoimento publicado no site!' : 'Depoimento rejeitado')
    },
    onError: () => toast.error('Erro ao atualizar depoimento'),
  })

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/admin/feedback/testimonials/${id}`, { method: 'DELETE' })
      if (!res.ok) throw new Error('Falha')
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-feedback-testimonials'] })
      toast.success('Depoimento excluído')
    },
    onError: () => toast.error('Erro ao excluir depoimento'),
  })

  const answered = nps.filter((n) => !n.dismissed)
  const avg = answered.length > 0 ? answered.reduce((s, n) => s + (n.score ?? 0), 0) / answered.length : null
  const promoters = answered.filter((n) => (n.score ?? 0) >= 9).length
  const neutrals  = answered.filter((n) => (n.score ?? 0) >= 7 && (n.score ?? 0) <= 8).length
  const detractors = answered.filter((n) => (n.score ?? 0) <= 6).length
  const pending = testimonials.filter((t) => t.status === 'pending')

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
          <MessageCircle className="w-6 h-6 text-[#C8714A]" />
          Feedback
        </h1>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
          Avaliações (NPS) e depoimentos enviados pelos usuários
        </p>
      </div>

      <div className="flex items-center gap-2">
        {(['nps', 'testimonials'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
              tab === t
                ? 'bg-[#C8714A] text-white'
                : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'
            }`}
          >
            {t === 'nps' ? 'Avaliações (NPS)' : `Depoimentos${pending.length > 0 ? ` (${pending.length})` : ''}`}
          </button>
        ))}
      </div>

      {tab === 'nps' ? (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
            {[
              { label: 'Nota média', value: avg !== null ? avg.toFixed(1) : '—', color: 'text-gray-700 dark:text-gray-200' },
              { label: 'Respostas', value: answered.length, color: 'text-gray-700 dark:text-gray-200' },
              { label: 'Promotores (9–10)', value: promoters, color: 'text-green-600 dark:text-green-400' },
              { label: 'Neutros (7–8)', value: neutrals, color: 'text-yellow-600 dark:text-yellow-400' },
              { label: 'Detratores (0–6)', value: detractors, color: 'text-red-600 dark:text-red-400' },
            ].map((s) => (
              <div key={s.label} className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-800 p-4">
                <p className="text-xs text-gray-500 dark:text-gray-400">{s.label}</p>
                <p className={`text-3xl font-bold ${s.color}`}>{s.value}</p>
              </div>
            ))}
          </div>

          <div className="space-y-2">
            {npsLoading ? (
              <p className="text-sm text-gray-500">Carregando...</p>
            ) : answered.length === 0 ? (
              <p className="text-sm text-gray-500">Nenhuma avaliação respondida ainda.</p>
            ) : (
              answered.map((n) => (
                <div key={n.id} className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-800 p-4 flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-900 dark:text-white">
                      {n.organization_name ?? 'Organização removida'} <span className="text-gray-400 font-normal">· {n.user_name ?? 'Usuário'}</span>
                    </p>
                    {n.comment && <p className="text-sm text-gray-600 dark:text-gray-400 mt-1 italic">&quot;{n.comment}&quot;</p>}
                    <p className="text-xs text-gray-400 mt-1">{dateOf(n.created_at)}</p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0 text-lg font-bold">
                    <Star className="w-4 h-4 fill-[#C8714A] text-[#C8714A]" />
                    {n.score}
                  </div>
                </div>
              ))
            )}
          </div>
        </>
      ) : (
        <div className="space-y-2">
          {testimonialsLoading ? (
            <p className="text-sm text-gray-500">Carregando...</p>
          ) : testimonials.length === 0 ? (
            <p className="text-sm text-gray-500">Nenhum depoimento enviado ainda.</p>
          ) : (
            testimonials
              .slice()
              .sort((a, b) => (a.status === 'pending' ? -1 : 1) - (b.status === 'pending' ? -1 : 1))
              .map((t) => {
                const name = t.organization_name ?? t.manual_name ?? 'Organização removida'
                return (
                <div key={t.id} className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-800 p-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-gray-900 dark:text-white">
                        {name} {t.user_name && <span className="text-gray-400 font-normal">· {t.user_name}</span>}
                      </p>
                      <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">&quot;{t.text}&quot;</p>
                      <p className="text-xs text-gray-400 mt-1">{dateOf(t.created_at)}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {t.status === 'pending' ? (
                        <>
                          <Button size="sm" className="gap-1 bg-green-600 hover:bg-green-700" onClick={() => review.mutate({ id: t.id, status: 'approved' })} disabled={review.isPending}>
                            <Check className="w-3.5 h-3.5" />Aprovar
                          </Button>
                          <Button size="sm" variant="outline" className="gap-1 text-red-600 border-red-200" onClick={() => review.mutate({ id: t.id, status: 'rejected' })} disabled={review.isPending}>
                            <X className="w-3.5 h-3.5" />Rejeitar
                          </Button>
                        </>
                      ) : (
                        <span className={`text-xs font-medium px-2 py-1 rounded-full ${t.status === 'approved' ? 'bg-green-100 text-green-700 dark:bg-green-950/50 dark:text-green-400' : 'bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-400'}`}>
                          {t.status === 'approved' ? 'Publicado' : 'Rejeitado'}
                        </span>
                      )}
                      <Button
                        size="sm" variant="outline"
                        className="gap-1 text-gray-500 hover:text-red-600 hover:border-red-200"
                        onClick={() => { if (confirm(`Excluir o depoimento de "${name}"?${t.status === 'approved' ? ' Ele sai do site imediatamente.' : ''}`)) remove.mutate(t.id) }}
                        disabled={remove.isPending}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                </div>
              )})
          )}
        </div>
      )}
    </div>
  )
}
