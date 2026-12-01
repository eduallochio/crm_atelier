'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Card } from '@/components/ui/card'
import { Textarea } from '@/components/ui/textarea'
import { Loader2, Star } from 'lucide-react'
import { useNpsStatus } from '@/hooks/use-nps'
import { useMyTestimonial, useSubmitTestimonial } from '@/hooks/use-testimonials'

const STATUS_LABEL: Record<string, string> = {
  pending: 'Em análise',
  approved: 'Publicado no site',
  rejected: 'Não aprovado — você pode reenviar',
}

/** Sua avaliação (somente leitura) + depoimento para a landing page (com moderação) */
export function FeedbackSection() {
  const { data: nps } = useNpsStatus()
  const { data: testimonial, isLoading } = useMyTestimonial()
  const submitTestimonial = useSubmitTestimonial()
  const [text, setText] = useState('')

  const canSubmit = !testimonial || testimonial.status === 'rejected'

  return (
    <Card className="p-6">
      <h2 className="text-lg font-semibold mb-4">Sua avaliação</h2>

      <div className="space-y-3 pb-4 border-b">
        {nps?.response ? (
          <>
            <Label>Nota que você deu ao sistema</Label>
            <div className="flex items-center gap-2">
              <Star className="h-4 w-4 text-[#C8714A] fill-[#C8714A]" aria-hidden="true" />
              <span className="text-sm font-semibold">{nps.response.score} / 10</span>
            </div>
            {nps.response.comment && (
              <p className="text-sm text-muted-foreground italic">&quot;{nps.response.comment}&quot;</p>
            )}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            Você ainda não avaliou o sistema. A pergunta aparece automaticamente no dashboard quando chegar a hora.
          </p>
        )}
      </div>

      <div className="space-y-3 pt-4">
        <Label htmlFor="testimonial">Depoimento para o site</Label>
        <p className="text-[13px] text-muted-foreground">
          Escreva um depoimento sobre sua experiência com o Meu Atelier Sistema. Após aprovação, ele pode aparecer na página inicial do site.
        </p>

        {isLoading ? null : canSubmit ? (
          <>
            <Textarea
              id="testimonial"
              placeholder={testimonial?.text || 'Conte como o sistema ajuda o seu dia a dia...'}
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={3}
            />
            {testimonial?.status === 'rejected' && (
              <p className="text-[12.5px] text-muted-foreground">Seu depoimento anterior não foi aprovado. Você pode reescrever e enviar de novo.</p>
            )}
            <Button
              type="button"
              size="sm"
              disabled={submitTestimonial.isPending || text.trim().length < 10}
              onClick={() => submitTestimonial.mutate(text, { onSuccess: () => setText('') })}
            >
              {submitTestimonial.isPending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Enviando...</> : 'Enviar depoimento'}
            </Button>
          </>
        ) : (
          <>
            <p className="text-sm rounded-lg border bg-muted/40 p-3">&quot;{testimonial!.text}&quot;</p>
            <p className="text-[12.5px] font-medium text-muted-foreground">{STATUS_LABEL[testimonial!.status]}</p>
          </>
        )}
      </div>
    </Card>
  )
}
