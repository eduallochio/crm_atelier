'use client'

import { useMemo, useState } from 'react'
import { AlertTriangle, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { useResetOrganizationData } from '@/hooks/use-data-reset'
import { expandDependencies, MODULE_LABELS, type ResetModule } from '@/lib/data-reset-shared'

const MODULE_OPTIONS: ResetModule[] = ['clients', 'orders', 'services', 'financial', 'inventory', 'suppliers']

interface DataResetDialogProps {
  organizationName: string
}

export function DataResetDialog({ organizationName }: DataResetDialogProps) {
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState<ResetModule[]>([])
  const [confirmText, setConfirmText] = useState('')
  const resetMutation = useResetOrganizationData()

  const expanded = useMemo(() => expandDependencies(selected), [selected])
  const extra = expanded.filter((m) => !selected.includes(m))
  // organizationName vem de /api/me (ainda carregando ou falho = ''). Exigir
  // que não esteja vazio evita que ''.trim() === confirmText.trim() destrave
  // o botão sem o usuário digitar nada, enquanto a query ainda não resolveu.
  const canConfirm =
    selected.length > 0 &&
    organizationName.trim().length > 0 &&
    confirmText.trim().toLowerCase() === organizationName.trim().toLowerCase()

  function toggleModule(mod: ResetModule, checked: boolean) {
    setSelected((prev) => (checked ? [...prev, mod] : prev.filter((m) => m !== mod)))
  }

  function handleOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setSelected([])
      setConfirmText('')
    }
  }

  function handleConfirm() {
    resetMutation.mutate(selected, {
      onSuccess: () => handleOpenChange(false),
    })
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button variant="destructive">Resetar dados da organização</Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-destructive" aria-hidden="true" />
            Resetar dados da organização
          </DialogTitle>
          <DialogDescription>
            Apaga permanentemente os dados dos módulos selecionados. Configurações, usuários e o
            cadastro da organização não são afetados. Essa ação não pode ser desfeita e não existe
            backup para recuperar os dados depois — considere exportar seus dados antes, na aba
            &quot;Exportar Dados&quot;. O Meu Atelier Sistema não se responsabiliza pelos dados
            apagados: ao confirmar, a responsabilidade pela exclusão é sua.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          {MODULE_OPTIONS.map((mod) => (
            <label key={mod} className="flex items-center gap-2 rounded-md border border-border p-2.5 text-sm">
              <Checkbox
                checked={selected.includes(mod)}
                onCheckedChange={(checked) => toggleModule(mod, checked === true)}
              />
              {MODULE_LABELS[mod]}
            </label>
          ))}
        </div>

        {extra.length > 0 && (
          <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
            Isso também vai apagar, por depender dos módulos marcados:{' '}
            <strong>{extra.map((m) => MODULE_LABELS[m]).join(', ')}</strong>.
          </div>
        )}

        {selected.length > 0 && (
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="confirm-org-name">
              Para confirmar, digite o nome da organização: <strong>{organizationName}</strong>
            </label>
            <Input
              id="confirm-org-name"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              autoComplete="off"
            />
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={resetMutation.isPending}>
            Cancelar
          </Button>
          <Button variant="destructive" onClick={handleConfirm} disabled={!canConfirm || resetMutation.isPending}>
            {resetMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Apagar dados selecionados
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
