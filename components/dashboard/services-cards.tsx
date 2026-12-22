'use client'

import { useState } from 'react'
import { Pencil, Trash2, DollarSign, Clock, Tag, TrendingUp, Copy, History } from 'lucide-react'
import type { Service } from '@/lib/validations/service'
import { useDeleteService, useToggleServiceStatus } from '@/hooks/use-services'
import { useServiceStats } from '@/hooks/use-service-stats'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { ServicePriceHistory } from './service-price-history'

interface ServicesCardsProps {
  services: Service[]
  onEdit: (service: Service) => void
  onDuplicate: (service: Service) => void
}

export function ServicesCards({ services, onEdit, onDuplicate }: ServicesCardsProps) {
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [historyService, setHistoryService] = useState<Service | null>(null)
  const deleteService = useDeleteService()
  const toggleStatus = useToggleServiceStatus()
  const { data: stats } = useServiceStats()

  const handleDelete = async () => {
    if (deleteId && !deleteService.isPending) {
      await deleteService.mutateAsync(deleteId)
      setDeleteId(null)
    }
  }

  const handleToggleStatus = async (id: string, currentStatus: boolean) => {
    if (toggleStatus.isPending) return
    await toggleStatus.mutateAsync({ id, ativo: !currentStatus })
  }

  const getServiceUsage = (serviceId: string) => {
    return stats?.serviceUsage.find(u => u.id === serviceId)
  }

  if (services.length === 0) {
    return (
      <div className="text-center py-12 bg-card rounded-lg border border-border">
        <p className="text-muted-foreground mb-2">Nenhum serviço cadastrado</p>
        <p className="text-sm text-muted-foreground/70">
          Comece adicionando seu primeiro serviço
        </p>
      </div>
    )
  }

  return (
    <>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {services.map((service) => {
          const usage = getServiceUsage(service.id)
          const tempoLabel = service.horas_trabalho != null
            ? `${service.horas_trabalho % 1 === 0 ? service.horas_trabalho : service.horas_trabalho.toFixed(1)}h`
            : service.tempo_estimado

          return (
            <div
              key={service.id}
              className={`relative bg-card rounded-2xl border border-border/40 overflow-hidden p-6 hover:shadow-lg hover:-translate-y-1 transition-all duration-300 ${
                !service.ativo ? 'opacity-60' : ''
              }`}
            >
              <div className="absolute inset-0 bg-violet-500 opacity-[0.05] dark:opacity-[0.10] pointer-events-none" />
              <div className="absolute -bottom-6 -right-6 w-20 h-20 rounded-full bg-violet-500 opacity-15 blur-2xl pointer-events-none" />
              {/* Header do Card */}
              <div className="flex items-start justify-between mb-4">
                <div className="flex-1">
                  <h3 className="font-semibold text-lg text-foreground mb-1">
                    {service.nome}
                  </h3>
                  {service.categoria && (
                    <div className="flex items-center text-sm text-blue-600 dark:text-blue-400 mb-2">
                      <Tag className="h-3 w-3 mr-1" />
                      {service.categoria}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    checked={service.ativo}
                    onCheckedChange={() => handleToggleStatus(service.id, service.ativo)}
                    disabled={toggleStatus.isPending}
                  />
                </div>
              </div>

              {/* Descrição */}
              {service.descricao && (
                <p className="text-sm text-muted-foreground mb-4 line-clamp-2">
                  {service.descricao}
                </p>
              )}

              {/* Detalhes */}
              <div className="space-y-2 mb-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Preço:</span>
                  <div className="flex flex-col items-end gap-1">
                    <div className="flex items-center text-lg font-semibold text-green-600 dark:text-green-400">
                      <DollarSign className="h-4 w-4" />
                      {Number(service.preco).toLocaleString('pt-BR', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </div>
                    <button
                      onClick={() => setHistoryService(service)}
                      className="flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300"
                      title="Ver histórico de preços"
                    >
                      <History className="h-3 w-3" />
                      Histórico
                    </button>
                  </div>
                </div>
                
                {tempoLabel && (
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-muted-foreground">Tempo:</span>
                    <div className="flex items-center text-sm text-foreground">
                      <Clock className="h-3 w-3 mr-1" />
                      {tempoLabel}
                    </div>
                  </div>
                )}

                {usage && (
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-muted-foreground">Vendas:</span>
                    <div className="flex items-center text-sm font-medium text-purple-600 dark:text-purple-400">
                      <TrendingUp className="h-3 w-3 mr-1" />
                      {usage.count}x (R$ {usage.revenue.toFixed(2)})
                    </div>
                  </div>
                )}
              </div>

              <Separator className="mb-4" />

              {/* Status Badge */}
              <div className="mb-4">
                <Badge variant={service.ativo ? 'default' : 'secondary'}>
                  {service.ativo ? '✓ Ativo' : '✕ Inativo'}
                </Badge>
              </div>

              {/* Ações */}
              <div className="flex gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onDuplicate(service)}
                  className="flex-1"
                  title="Duplicar serviço"
                >
                  <Copy className="h-4 w-4 mr-1" />
                  Duplicar
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onEdit(service)}
                  className="flex-1"
                  title="Editar serviço"
                >
                  <Pencil className="h-4 w-4 mr-1" />
                  Editar
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setDeleteId(service.id)}
                  className="text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/50"
                  title="Excluir serviço"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )
        })}
      </div>

      <AlertDialog open={!!deleteId} onOpenChange={() => setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirmar exclusão</AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja excluir este serviço? Esta ação não pode ser
              desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={deleteService.isPending}
              className="bg-red-600 hover:bg-red-700"
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {historyService && (
        <ServicePriceHistory
          serviceId={historyService.id}
          serviceName={historyService.nome}
          open={!!historyService}
          onOpenChange={(open) => !open && setHistoryService(null)}
        />
      )}
    </>
  )
}
