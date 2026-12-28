'use client'

import { useQuery } from '@tanstack/react-query'
import { ShieldAlert } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { DataResetDialog } from '@/components/forms/data-reset-dialog'

export function DataResetForm() {
  const { data: me, isLoading } = useQuery({
    queryKey: ['me'],
    queryFn: async () => { const r = await fetch('/api/me'); return r.ok ? r.json() : null },
  })

  // Evita montar o dialog com organizationName vazio (ainda carregando, ou
  // /api/me falhou) — o campo de confirmação por nome da organização depende
  // desse valor não ser vazio para funcionar como proteção de verdade.
  if (isLoading) {
    return (
      <Card className="p-6">
        <p className="text-sm text-muted-foreground">Carregando...</p>
      </Card>
    )
  }

  if (!me || !me.isOwner) {
    return (
      <Card className="p-6">
        <div className="flex items-start gap-3 text-sm text-muted-foreground">
          <ShieldAlert className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          <p>Só o dono da organização pode resetar dados.</p>
        </div>
      </Card>
    )
  }

  return (
    <Card className="space-y-4 border-destructive/30 p-6">
      <Alert variant="destructive">
        <ShieldAlert className="h-4 w-4" />
        <AlertTitle>Ação irreversível</AlertTitle>
        <AlertDescription>
          Apagar dados aqui não pode ser desfeito — não existe backup nem forma de recuperação
          depois de concluído. O Meu Atelier Sistema não se responsabiliza pelos dados apagados
          por essa ação: a responsabilidade é de quem confirmar a exclusão. Escolha só os módulos
          que você realmente quer zerar — as configurações do sistema e os usuários cadastrados
          não são afetados.
        </AlertDescription>
      </Alert>
      <DataResetDialog organizationName={me.organizationName ?? ''} />
    </Card>
  )
}
