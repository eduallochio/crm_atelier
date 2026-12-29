'use client'

import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import * as z from 'zod'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useSystemPreferences, useUpdateSystemPreferences } from '@/hooks/use-settings'
import { usePlanUsage } from '@/hooks/use-plan-usage'
import { PlanLockedToggle } from '@/components/ui/plan-locked-toggle'
import { Loader2, Monitor, Package, Clock } from 'lucide-react'
import { useWatch } from 'react-hook-form'
import { useEffect } from 'react'
import { toast } from 'sonner'

const systemSettingsSchema = z.object({
  language: z.enum(['pt-BR', 'en-US', 'es-ES']),
  timezone: z.string(),
  date_format: z.enum(['dd/MM/yyyy', 'MM/dd/yyyy', 'yyyy-MM-dd']),
  time_format: z.enum(['12h', '24h']),
  currency: z.enum(['BRL', 'USD', 'EUR']),
  controla_estoque: z.boolean(),
  fechamento_automatico_caixa: z.boolean(),
  usa_embalagem: z.boolean(),
  embalagem_soma_total: z.boolean(),
  embalagem_destacar_recibo: z.boolean(),
})

type SystemSettings = z.infer<typeof systemSettingsSchema>

const LANGUAGES = [
  { value: 'pt-BR' as const, label: 'Português (Brasil)' },
  { value: 'en-US' as const, label: 'English (US)' },
  { value: 'es-ES' as const, label: 'Español' },
] as const

const TIMEZONES = [
  { value: 'America/Sao_Paulo', label: 'Brasília (GMT-3)' },
  { value: 'America/New_York', label: 'Nova York (GMT-5)' },
  { value: 'Europe/London', label: 'Londres (GMT+0)' },
  { value: 'Europe/Madrid', label: 'Madri (GMT+1)' },
  { value: 'Asia/Tokyo', label: 'Tóquio (GMT+9)' },
] as const

const CURRENCIES = [
  { value: 'BRL' as const, label: 'Real Brasileiro', symbol: 'R$' },
  { value: 'USD' as const, label: 'Dólar Americano', symbol: '$' },
  { value: 'EUR' as const, label: 'Euro', symbol: '€' },
] as const

const DATE_FORMATS = [
  { value: 'dd/MM/yyyy' as const, label: 'DD/MM/YYYY', example: '31/12/2026' },
  { value: 'MM/dd/yyyy' as const, label: 'MM/DD/YYYY', example: '12/31/2026' },
  { value: 'yyyy-MM-dd' as const, label: 'YYYY-MM-DD', example: '2026-12-31' },
] as const

export function SystemSettingsForm() {
  const { data: settings } = useSystemPreferences()
  const updateSettings = useUpdateSystemPreferences()

  const form = useForm<SystemSettings>({
    resolver: zodResolver(systemSettingsSchema),
    defaultValues: {
      language: 'pt-BR',
      timezone: 'America/Sao_Paulo',
      date_format: 'dd/MM/yyyy',
      time_format: '24h',
      currency: 'BRL',
      controla_estoque: false,
      fechamento_automatico_caixa: true,
      usa_embalagem: false,
      embalagem_soma_total: false,
      embalagem_destacar_recibo: false,
    },
  })

  const { data: planUsage } = usePlanUsage()
  const isFree = planUsage?.plan === 'free'

  useEffect(() => {
    if (settings) {
      form.reset({
        language: settings.language || 'pt-BR',
        timezone: settings.timezone || 'America/Sao_Paulo',
        date_format: settings.date_format || 'dd/MM/yyyy',
        time_format: settings.time_format || '24h',
        currency: settings.currency || 'BRL',
        controla_estoque: !!settings.controla_estoque,
        fechamento_automatico_caixa: settings.fechamento_automatico_caixa !== false,
        usa_embalagem: !!settings.usa_embalagem,
        embalagem_soma_total: !!settings.embalagem_soma_total,
        embalagem_destacar_recibo: !!settings.embalagem_destacar_recibo,
      })
    }
  }, [settings, form])

  const currency = useWatch({ control: form.control, name: 'currency' })
  const language = useWatch({ control: form.control, name: 'language' })
  const timezone = useWatch({ control: form.control, name: 'timezone' })
  const dateFormat = useWatch({ control: form.control, name: 'date_format' })
  const timeFormat = useWatch({ control: form.control, name: 'time_format' })
  const controlaEstoque = useWatch({ control: form.control, name: 'controla_estoque' })
  const fechamentoAutomatico = useWatch({ control: form.control, name: 'fechamento_automatico_caixa' })
  const usaEmbalagem = useWatch({ control: form.control, name: 'usa_embalagem' })
  const embalagemSomaTotal = useWatch({ control: form.control, name: 'embalagem_soma_total' })
  const embalagemDestacarRecibo = useWatch({ control: form.control, name: 'embalagem_destacar_recibo' })

  const onSubmit = async (data: SystemSettings) => {
    if (!settings?.organization_id) {
      toast.error('Organização não encontrada')
      return
    }

    try {
      await updateSettings.mutateAsync({
        organization_id: settings.organization_id,
        theme: 'light',
        language: data.language,
        timezone: data.timezone,
        date_format: data.date_format,
        time_format: data.time_format,
        currency: data.currency,
        compact_mode: false,
        show_tooltips: true,
        controla_estoque: data.controla_estoque,
        fechamento_automatico_caixa: data.fechamento_automatico_caixa,
        usa_embalagem: data.usa_embalagem,
        embalagem_soma_total: data.embalagem_soma_total,
        embalagem_destacar_recibo: data.embalagem_destacar_recibo,
      })
      toast.success('Preferências salvas com sucesso!')
    } catch (error) {
      console.error('Erro ao salvar preferências:', error)
      toast.error('Erro ao salvar preferências')
    }
  }

  const getCurrencySymbol = (curr: string) => {
    const found = CURRENCIES.find(c => c.value === curr)
    return found?.symbol || 'R$'
  }

  return (
    <Card className="p-6">
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
        {/* Localização */}
        <div>
          <div className="flex items-center gap-2 mb-4">
            <Monitor className="h-5 w-5 text-muted-foreground" />
            <h3 className="text-lg font-semibold text-foreground">Localização e Formato</h3>
          </div>

          <div className="space-y-4">
            {/* Idioma */}
            <div className="space-y-2">
              <Label htmlFor="language">Idioma da Interface</Label>
              <Select
                value={language}
                onValueChange={(value) => form.setValue('language', value as 'pt-BR' | 'en-US' | 'es-ES', { shouldDirty: true })}
              >
                <SelectTrigger id="language">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LANGUAGES.map((lang) => (
                    <SelectItem key={lang.value} value={lang.value}>
                      {lang.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Fuso Horário */}
            <div className="space-y-2">
              <Label htmlFor="timezone">Fuso Horário</Label>
              <Select
                value={timezone}
                onValueChange={(value) => form.setValue('timezone', value, { shouldDirty: true })}
              >
                <SelectTrigger id="timezone">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TIMEZONES.map((tz) => (
                    <SelectItem key={tz.value} value={tz.value}>
                      {tz.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Formato de Data */}
            <div className="space-y-2">
              <Label htmlFor="date_format">Formato de Data</Label>
              <Select
                value={dateFormat}
                onValueChange={(value) => form.setValue('date_format', value as 'dd/MM/yyyy' | 'MM/dd/yyyy' | 'yyyy-MM-dd', { shouldDirty: true })}
              >
                <SelectTrigger id="date_format">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DATE_FORMATS.map((format) => (
                    <SelectItem key={format.value} value={format.value}>
                      {format.label} ({format.example})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Formato de Hora */}
            <div className="space-y-2">
              <Label htmlFor="time_format">Formato de Hora</Label>
              <Select
                value={timeFormat}
                onValueChange={(value) => form.setValue('time_format', value as '12h' | '24h', { shouldDirty: true })}
              >
                <SelectTrigger id="time_format">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="24h">24 horas (14:30)</SelectItem>
                  <SelectItem value="12h">12 horas (2:30 PM)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Moeda */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="currency">Moeda</Label>
                <Select
                  value={currency}
                  onValueChange={(value) => form.setValue('currency', value as 'BRL' | 'USD' | 'EUR', { shouldDirty: true })}
                >
                  <SelectTrigger id="currency">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CURRENCIES.map((curr) => (
                      <SelectItem key={curr.value} value={curr.value}>
                        {curr.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="currency_symbol">Símbolo</Label>
                <Input
                  id="currency_symbol"
                  value={getCurrencySymbol(currency)}
                  readOnly
                  className="bg-muted"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Caixa */}
        <div className="border-t border-border pt-6">
          <div className="flex items-center gap-2 mb-4">
            <Clock className="h-5 w-5 text-muted-foreground" />
            <h3 className="text-lg font-semibold text-foreground">Caixa</h3>
          </div>
          <div className="rounded-lg border border-border bg-muted/30 p-4">
            <div className="flex items-start justify-between gap-4">
              <div className="flex-1">
                <p className="text-sm font-medium text-foreground">Fechamento automático à meia-noite</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Quando ativo, todos os caixas abertos são fechados automaticamente às 00:00 com o saldo esperado.
                  Ao abrir o sistema pela primeira vez no dia, um lembrete de abrir o caixa será exibido.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={fechamentoAutomatico}
                onClick={() => form.setValue('fechamento_automatico_caixa', !fechamentoAutomatico, { shouldDirty: true })}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  fechamentoAutomatico ? 'bg-primary' : 'bg-input'
                }`}
              >
                <span
                  className={`pointer-events-none block h-5 w-5 rounded-full bg-background shadow-lg ring-0 transition-transform ${
                    fechamentoAutomatico ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
            {fechamentoAutomatico && (
              <div className="mt-3 pt-3 border-t border-border/60">
                <p className="text-xs text-muted-foreground">✓ Caixas fechados às 00:00 com saldo esperado</p>
                <p className="text-xs text-muted-foreground mt-0.5">✓ Lembrete diário ao abrir o sistema sem caixa ativo</p>
              </div>
            )}
          </div>
        </div>

        {/* Módulos */}
        <div className="border-t border-border pt-6">
          <div className="flex items-center gap-2 mb-4">
            <Package className="h-5 w-5 text-muted-foreground" />
            <h3 className="text-lg font-semibold text-foreground">Módulos</h3>
          </div>
          <div className="rounded-lg border border-border bg-muted/30 p-4">
            <div className="flex items-start justify-between gap-4">
              <div className="flex-1">
                <p className="text-sm font-medium text-foreground">Controle de Estoque</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Habilita o rastreamento de materiais nas ordens de serviço. Ao concluir uma OS,
                  os materiais utilizados são automaticamente debitados do estoque.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={controlaEstoque}
                onClick={() => form.setValue('controla_estoque', !controlaEstoque, { shouldDirty: true })}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  controlaEstoque ? 'bg-primary' : 'bg-input'
                }`}
              >
                <span
                  className={`pointer-events-none block h-5 w-5 rounded-full bg-background shadow-lg ring-0 transition-transform ${
                    controlaEstoque ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
            {controlaEstoque && (
              <div className="mt-3 pt-3 border-t border-border/60">
                <p className="text-xs text-muted-foreground">
                  ✓ Seção &quot;Materiais Utilizados&quot; visível nas ordens de serviço
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  ✓ Saída automática do estoque ao concluir a OS
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  ✓ Histórico de saídas disponível em Estoque → Relatórios
                </p>
              </div>
            )}
          </div>

          {isFree ? (
            <PlanLockedToggle
              title="Embalagem"
              description="Habilita o campo Embalagem nas ordens de serviço, separado de Materiais, com baixa automática de estoque e destaque opcional no recibo."
            />
          ) : (
            <div className="rounded-lg border border-border bg-muted/30 p-4 mt-4">
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1">
                  <p className="text-sm font-medium text-foreground">Embalagem</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Habilita o campo Embalagem nas ordens de serviço, separado de Materiais. Use produtos
                    marcados como &quot;Este produto é embalagem&quot; no cadastro de Estoque.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={usaEmbalagem}
                  onClick={() => form.setValue('usa_embalagem', !usaEmbalagem, { shouldDirty: true })}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    usaEmbalagem ? 'bg-primary' : 'bg-input'
                  }`}
                >
                  <span
                    className={`pointer-events-none block h-5 w-5 rounded-full bg-background shadow-lg ring-0 transition-transform ${
                      usaEmbalagem ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
              {usaEmbalagem && (
                <div className="mt-3 pt-3 border-t border-border/60 space-y-3">
                  <p className="text-xs text-muted-foreground">
                    ✓ Seção &quot;Embalagem&quot; visível nas ordens de serviço, com baixa automática de estoque
                  </p>

                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1">
                      <p className="text-xs font-medium text-foreground">Somar valor da embalagem ao total da OS</p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Usa o preço de custo do produto como valor cobrado e soma ao total do pedido.
                        Quando desligado, a embalagem só controla estoque, sem afetar o valor cobrado.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={embalagemSomaTotal}
                      onClick={() => form.setValue('embalagem_soma_total', !embalagemSomaTotal, { shouldDirty: true })}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        embalagemSomaTotal ? 'bg-primary' : 'bg-input'
                      }`}
                    >
                      <span
                        className={`pointer-events-none block h-5 w-5 rounded-full bg-background shadow-lg ring-0 transition-transform ${
                          embalagemSomaTotal ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {embalagemSomaTotal && (
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex-1">
                        <p className="text-xs font-medium text-foreground">Destacar embalagem no recibo do cliente</p>
                        <p className="text-[11px] text-muted-foreground mt-0.5">
                          Mostra uma linha separada &quot;Embalagem: R$ X&quot; no PDF/recibo enviado ao cliente,
                          em vez de somar o valor de forma invisível ao total dos serviços.
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={embalagemDestacarRecibo}
                        onClick={() => form.setValue('embalagem_destacar_recibo', !embalagemDestacarRecibo, { shouldDirty: true })}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                          embalagemDestacarRecibo ? 'bg-primary' : 'bg-input'
                        }`}
                      >
                        <span
                          className={`pointer-events-none block h-5 w-5 rounded-full bg-background shadow-lg ring-0 transition-transform ${
                            embalagemDestacarRecibo ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Botões de Ação */}
        <div className="sticky bottom-0 -mx-6 -mb-6 flex justify-end gap-3 border-t border-border bg-card px-6 py-4">
          <Button
            type="button"
            variant="outline"
            onClick={() => form.reset()}
          >
            Cancelar
          </Button>
          <Button
            type="submit"
            disabled={updateSettings.isPending || !form.formState.isDirty}
          >
            {updateSettings.isPending && (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            )}
            Salvar Alterações
          </Button>
        </div>
      </form>
    </Card>
  )
}
