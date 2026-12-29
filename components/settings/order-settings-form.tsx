'use client'

import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { orderSettingsSchema, type OrderSettingsInput } from '@/lib/validations/settings'
import { useOrderSettings, useUpdateOrderSettings, useOrganizationSettings } from '@/hooks/use-settings'
import { usePlanUsage } from '@/hooks/use-plan-usage'
import { PlanLockedToggle } from '@/components/ui/plan-locked-toggle'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { Loader2 } from 'lucide-react'
import { useEffect } from 'react'
import { CLAUSULA_CONTRATO_PADRAO } from '@/lib/utils/contract-pdf'

export function OrderSettingsForm() {
  const { data: settings, isLoading, error } = useOrderSettings()
  const { data: orgSettings } = useOrganizationSettings()
  const updateSettings = useUpdateOrderSettings()
  const hasLogo = !!orgSettings?.logo_url
  const { data: planUsage } = usePlanUsage()
  const isFree = planUsage?.plan === 'free'

  const form = useForm({
    resolver: zodResolver(orderSettingsSchema),
    defaultValues: {
      order_prefix: 'OS',
      order_start_number: 1,
      order_number_format: 'sequential' as const,
      default_status: 'pendente',
      require_client: true,
      require_service: true,
      require_delivery_date: true,
      require_payment_method: false,
      default_delivery_days: 7,
      printer_width: '80mm' as const,
      auto_generate_pdf: true,
      show_logo_on_print: false,
      usa_horario_retirada: false,
      usa_taxa_urgencia: false,
      usa_contrato_formal: false,
      clausula_contrato_texto: CLAUSULA_CONTRATO_PADRAO,
    },
  })

  const orderNumberFormat = useWatch({ control: form.control, name: 'order_number_format' })
  const requireClient = useWatch({ control: form.control, name: 'require_client' })
  const requireService = useWatch({ control: form.control, name: 'require_service' })
  const requireDeliveryDate = useWatch({ control: form.control, name: 'require_delivery_date' })
  const requirePaymentMethod = useWatch({ control: form.control, name: 'require_payment_method' })

  useEffect(() => {
    if (settings) {
      form.reset({
        order_prefix: settings.order_prefix || 'OS',
        order_start_number: settings.order_start_number,
        order_number_format: settings.order_number_format,
        default_status: settings.default_status,
        require_client: settings.require_client,
        require_service: settings.require_service,
        require_delivery_date: settings.require_delivery_date,
        require_payment_method: settings.require_payment_method,
        default_delivery_days: settings.default_delivery_days,
        printer_width: (settings.printer_width === '58mm' ? '58mm' : '80mm') as '58mm' | '80mm',
        auto_generate_pdf: settings.auto_generate_pdf !== false,
        show_logo_on_print: !!settings.show_logo_on_print,
        usa_horario_retirada: !!settings.usa_horario_retirada,
        usa_taxa_urgencia: !!settings.usa_taxa_urgencia,
        usa_contrato_formal: !!settings.usa_contrato_formal,
        clausula_contrato_texto: settings.clausula_contrato_texto || CLAUSULA_CONTRATO_PADRAO,
      })
    }
  }, [settings, form])

  const onSubmit = (data: OrderSettingsInput) => {
    if (settings?.organization_id) {
      updateSettings.mutate({ ...data, organization_id: settings.organization_id })
    }
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center p-8">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    )
  }

  return (
    <Card className="p-6">
      <h2 className="text-lg font-semibold mb-4">Numeração de Ordens</h2>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-2">
            <Label htmlFor="order_prefix">Prefixo</Label>
            <Input
              id="order_prefix"
              {...form.register('order_prefix')}
              placeholder="OS"
              maxLength={10}
            />
            <p className="text-xs text-muted-foreground">Ex: OS, ORD, SRV</p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="order_start_number">Número Inicial</Label>
            <Input
              id="order_start_number"
              type="number"
              min="1"
              {...form.register('order_start_number', { valueAsNumber: true })}
            />
            <p className="text-xs text-muted-foreground">Primeira ordem de serviço</p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="order_number_format">Formato</Label>
            <select
              id="order_number_format"
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              {...form.register('order_number_format')}
            >
              <option value="sequential">Sequencial</option>
              <option value="yearly">Anual</option>
              <option value="monthly">Mensal</option>
            </select>
            <p className="text-xs text-muted-foreground">
              {orderNumberFormat === 'sequential' && 'Ex: OS-0001, OS-0002'}
              {orderNumberFormat === 'yearly' && 'Ex: OS-2024-0001'}
              {orderNumberFormat === 'monthly' && 'Ex: OS-202401-0001'}
            </p>
          </div>
        </div>

        <div className="pt-4 border-t">
          <h3 className="text-md font-medium mb-4">Status Padrão</h3>
          <div className="space-y-2">
            <Label htmlFor="default_status">Status Inicial</Label>
            <select
              id="default_status"
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              {...form.register('default_status')}
            >
              <option value="pendente">Pendente</option>
              <option value="em_andamento">Em Andamento</option>
              <option value="concluido">Concluído</option>
              <option value="cancelado">Cancelado</option>
            </select>
            <p className="text-xs text-muted-foreground">Status atribuído a novas ordens</p>
          </div>
        </div>

        <div className="pt-4 border-t">
          <h3 className="text-md font-medium mb-4">Campos Obrigatórios</h3>
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <Label htmlFor="require_client" className="cursor-pointer">
                  Cliente obrigatório
                </Label>
                <p className="text-xs text-muted-foreground">
                  Exigir seleção de cliente ao criar ordem
                </p>
              </div>
              <Switch
                id="require_client"
                checked={requireClient}
                onCheckedChange={(checked) => form.setValue('require_client', checked)}
              />
            </div>

            <div className="flex items-center justify-between">
              <div>
                <Label htmlFor="require_service" className="cursor-pointer">
                  Serviço obrigatório
                </Label>
                <p className="text-xs text-muted-foreground">
                  Exigir ao menos um serviço na ordem
                </p>
              </div>
              <Switch
                id="require_service"
                checked={requireService}
                onCheckedChange={(checked) => form.setValue('require_service', checked)}
              />
            </div>

            <div className="flex items-center justify-between">
              <div>
                <Label htmlFor="require_delivery_date" className="cursor-pointer">
                  Data de entrega obrigatória
                </Label>
                <p className="text-xs text-muted-foreground">
                  Exigir data de entrega ao criar ordem
                </p>
              </div>
              <Switch
                id="require_delivery_date"
                checked={requireDeliveryDate}
                onCheckedChange={(checked) => form.setValue('require_delivery_date', checked)}
              />
            </div>

            <div className="flex items-center justify-between">
              <div>
                <Label htmlFor="require_payment_method" className="cursor-pointer">
                  Forma de pagamento obrigatória
                </Label>
                <p className="text-xs text-muted-foreground">
                  Exigir forma de pagamento ao criar ordem
                </p>
              </div>
              <Switch
                id="require_payment_method"
                checked={requirePaymentMethod}
                onCheckedChange={(checked) => form.setValue('require_payment_method', checked)}
              />
            </div>
          </div>
        </div>

        <div className="pt-4 border-t">
          <h3 className="text-md font-medium mb-4">Prazos Padrão</h3>
          <div className="space-y-2">
            <Label htmlFor="default_delivery_days">Dias para entrega</Label>
            <Input
              id="default_delivery_days"
              type="number"
              min="1"
              max="365"
              {...form.register('default_delivery_days', { valueAsNumber: true })}
            />
            <p className="text-xs text-muted-foreground">
              Número padrão de dias entre abertura e entrega da ordem
            </p>
          </div>

          {isFree ? (
            <div className="mt-4 pt-4 border-t">
              <PlanLockedToggle
                title="Usar horário de retirada na OS"
                description="Exibe um campo de horário (além da data) ao lado da previsão de entrega."
              />
            </div>
          ) : (
            <div className="flex items-center justify-between mt-4 pt-4 border-t">
              <div>
                <Label htmlFor="usa_horario_retirada" className="cursor-pointer">
                  Usar horário de retirada na OS
                </Label>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Exibe um campo de horário (além da data) ao lado da previsão de entrega
                </p>
              </div>
              <Switch
                id="usa_horario_retirada"
                checked={form.watch('usa_horario_retirada') ?? false}
                onCheckedChange={(checked) => form.setValue('usa_horario_retirada', checked)}
              />
            </div>
          )}

          {isFree ? (
            <div className="mt-4 pt-4 border-t">
              <PlanLockedToggle
                title="Taxa de urgência de entrega"
                description="Habilita um campo na ordem de serviço para marcar “Entrega urgente” e cobrar uma taxa extra, em percentual ou em valor fixo."
              />
            </div>
          ) : (
            <div className="flex items-center justify-between mt-4 pt-4 border-t">
              <div>
                <Label htmlFor="usa_taxa_urgencia" className="cursor-pointer">
                  Taxa de urgência de entrega
                </Label>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Habilita o checkbox &quot;Entrega urgente&quot; na ordem, com taxa em % ou R$ somada ao total antes do desconto
                </p>
              </div>
              <Switch
                id="usa_taxa_urgencia"
                checked={form.watch('usa_taxa_urgencia') ?? false}
                onCheckedChange={(checked) => form.setValue('usa_taxa_urgencia', checked)}
              />
            </div>
          )}

          <div className="flex items-center justify-between mt-4 pt-4 border-t">
            <div>
              <Label htmlFor="usa_contrato_formal" className="cursor-pointer">
                Gerar contrato formal em PDF
              </Label>
              <p className="text-xs text-muted-foreground mt-0.5">
                Adiciona a opção &quot;Gerar contrato&quot; na ordem de serviço: um PDF em A4 com os itens,
                o sinal pago e o saldo a pagar em destaque, a cláusula de responsabilidade abaixo e campos
                de assinatura do ateliê e da cliente.
              </p>
            </div>
            <Switch
              id="usa_contrato_formal"
              checked={form.watch('usa_contrato_formal') ?? false}
              onCheckedChange={(checked) => form.setValue('usa_contrato_formal', checked)}
            />
          </div>
          {form.watch('usa_contrato_formal') && (
            <div className="mt-3">
              <Label htmlFor="clausula_contrato_texto">Cláusula de responsabilidade</Label>
              <Textarea
                id="clausula_contrato_texto"
                className="mt-1.5"
                rows={3}
                {...form.register('clausula_contrato_texto')}
              />
              <p className="text-xs text-muted-foreground mt-1">
                Já vem preenchida com um texto padrão — altere como quiser.
              </p>
            </div>
          )}
        </div>

        <div className="pt-4 border-t">
          <h3 className="text-md font-medium mb-4">Impressora Térmica</h3>
          <div className="space-y-2">
            <Label>Largura do papel</Label>
            <div className="flex gap-3">
              {(['80mm', '58mm'] as const).map((w) => (
                <label
                  key={w}
                  className={`flex items-center gap-3 flex-1 border rounded-lg p-4 cursor-pointer transition-colors ${
                    form.watch('printer_width') === w
                      ? 'border-primary bg-primary/5'
                      : 'border-border hover:bg-muted/50'
                  }`}
                >
                  <input
                    type="radio"
                    value={w}
                    {...form.register('printer_width')}
                    className="accent-primary"
                  />
                  <div>
                    <p className="font-medium text-sm">{w}</p>
                    <p className="text-xs text-muted-foreground">
                      {w === '80mm' ? 'Padrão — maioria das impressoras térmicas' : 'Compacta — impressoras menores'}
                    </p>
                  </div>
                </label>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between mt-4 pt-4 border-t">
            <div>
              <Label htmlFor="auto_generate_pdf" className="cursor-pointer">
                Gerar PDF automaticamente ao criar OS
              </Label>
              <p className="text-xs text-muted-foreground mt-0.5">
                Quando ativado, o PDF é gerado automaticamente após salvar cada nova ordem
              </p>
            </div>
            <Switch
              id="auto_generate_pdf"
              checked={form.watch('auto_generate_pdf') ?? true}
              onCheckedChange={(checked) => form.setValue('auto_generate_pdf', checked)}
            />
          </div>

          <div className="flex items-center justify-between mt-4 pt-4 border-t">
            <div>
              <Label htmlFor="show_logo_on_print" className={hasLogo ? 'cursor-pointer' : 'cursor-not-allowed text-muted-foreground'}>
                Incluir logo da organização na impressão
              </Label>
              <p className="text-xs text-muted-foreground mt-0.5">
                {hasLogo
                  ? 'Exibe a logo cadastrada no topo do cupom/PDF e no texto enviado por WhatsApp'
                  : 'Cadastre uma logo em Configurações → Organização para habilitar esta opção'}
              </p>
            </div>
            <Switch
              id="show_logo_on_print"
              checked={hasLogo && (form.watch('show_logo_on_print') ?? false)}
              disabled={!hasLogo}
              onCheckedChange={(checked) => form.setValue('show_logo_on_print', checked)}
            />
          </div>
        </div>

        <div className="sticky bottom-0 -mx-6 -mb-6 flex justify-end border-t bg-card px-6 py-4">
          <Button
            type="submit"
            disabled={updateSettings.isPending || !settings?.organization_id}
          >
            {updateSettings.isPending ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Salvando...
              </>
            ) : (
              'Salvar Alterações'
            )}
          </Button>
        </div>

        {!settings?.organization_id && !isLoading && (
          <p className="text-sm text-red-600">
            Erro: Não foi possível carregar as configurações. Recarregue a página.
          </p>
        )}

        {updateSettings.isSuccess && (
          <p className="text-sm text-green-600">Configurações salvas com sucesso!</p>
        )}
      </form>
      </Card>
  )
}