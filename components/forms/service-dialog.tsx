'use client'

import { useEffect, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { serviceSchema, type ServiceInput, type Service, type ServiceMaterial } from '@/lib/validations/service'
import { useCreateService, useUpdateService } from '@/hooks/use-services'
import { usePlanLimit } from '@/hooks/use-plan-usage'
import { PlanLimitBanner } from '@/components/ui/plan-limit-banner'
import { useSystemPreferences, useFinancialSettings, useUpdateFinancialSettings } from '@/hooks/use-settings'
import { type Product } from '@/hooks/use-inventory'
import { calcularPrecoSugerido, calcularRateioCustoFixo, type PricingMode } from '@/lib/pricing'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { Check, ChevronsUpDown, Plus, Trash2, Package, AlertTriangle } from 'lucide-react'
import { cn } from '@/lib/utils'

interface ServiceDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  service?: Service | null
}

export function ServiceDialog({ open, onOpenChange, service }: ServiceDialogProps) {
  const createService = useCreateService()
  const updateService = useUpdateService()
  const isEditing = !!service?.id
  const planLimit = usePlanLimit('services')

  const { data: systemPrefs } = useSystemPreferences()
  const controlaEstoque = !!systemPrefs?.controla_estoque
  const { data: financialSettings } = useFinancialSettings()
  const updateFinancialSettings = useUpdateFinancialSettings()
  const isFreePlan = planLimit.isFree

  // Calculadora de preço sugerido (Pro) — estado próprio, fora do RHF, igual a `materiais`
  const [calcHoras, setCalcHoras] = useState('')
  const [calcValorHora, setCalcValorHora] = useState('')
  const [calcModo, setCalcModo] = useState<PricingMode>('markup_sobre_venda')
  const [calcMargem, setCalcMargem] = useState('50')
  const [calcMultiplicador, setCalcMultiplicador] = useState('2')

  // Produtos do catálogo (apenas quando controle de estoque ativo)
  const { data: products = [] } = useQuery<Product[]>({
    queryKey: ['products'],
    queryFn: async () => {
      const res = await fetch('/api/inventory/products')
      if (!res.ok) throw new Error('Erro ao buscar produtos')
      return res.json()
    },
    enabled: controlaEstoque,
  })
  const activeProducts = products.filter(p => p.ativo)

  // Estado local dos materiais (fora do RHF para simplicidade)
  const [materiais, setMateriais] = useState<ServiceMaterial[]>([])
  const [productPopoverOpen, setProductPopoverOpen] = useState(false)
  const [productSearch, setProductSearch] = useState('')
  const [selectedProductId, setSelectedProductId] = useState('')
  const [materialQtd, setMaterialQtd] = useState(1)

  // Categorias predefinidas comuns
  const commonCategories = [
    'Costura', 'Ajuste', 'Reforma', 'Conserto', 'Customização',
    'Barra', 'Zíper', 'Botões', 'Bordado', 'Aplicação',
  ]

  const {
    register,
    handleSubmit,
    formState: { errors },
    reset,
    setValue,
    control,
  } = useForm<ServiceInput>({
    resolver: zodResolver(serviceSchema),
    defaultValues: {
      nome: '',
      descricao: '',
      preco: '',
      categoria: '',
      tempo_estimado: '',
      horas_trabalho: undefined,
      materiais_produtos: [],
      observacoes_tecnicas: '',
      nivel_dificuldade: '',
      tempo_minimo: '',
      tempo_maximo: '',
      ativo: true,
    },
  })

  const ativo = useWatch({ control, name: 'ativo' })
  const preco = useWatch({ control, name: 'preco' })

  // Reset form quando abrir/fechar ou mudar serviço
  useEffect(() => {
    if (open) {
      const parsed: ServiceMaterial[] = service?.materiais_produtos ?? []
      setMateriais(service ? parsed : []) // limpa materiais ao criar novo
      setSelectedProductId('')
      setMaterialQtd(1)
      setProductSearch('')
      setCalcHoras('')
      setCalcValorHora(financialSettings?.valor_hora_padrao != null ? String(financialSettings.valor_hora_padrao) : '')
      setCalcModo((financialSettings?.pricing_modo_padrao as PricingMode) || 'markup_sobre_venda')
      setCalcMargem(financialSettings?.pricing_margem_padrao != null ? String(financialSettings.pricing_margem_padrao) : '50')
      setCalcMultiplicador(financialSettings?.pricing_multiplicador_padrao != null ? String(financialSettings.pricing_multiplicador_padrao) : '2')

      if (service) {
        reset({
          nome: service.nome,
          descricao: service.descricao || '',
          preco: Number(service.preco).toFixed(2).replace('.', ','),
          categoria: service.categoria || '',
          tempo_estimado: service.tempo_estimado || '',
          horas_trabalho: service.horas_trabalho ?? undefined,
          materiais_produtos: parsed,
          observacoes_tecnicas: service.observacoes_tecnicas || '',
          nivel_dificuldade: (service.nivel_dificuldade || '') as '' | 'facil' | 'medio' | 'dificil',
          tempo_minimo: service.tempo_minimo || '',
          tempo_maximo: service.tempo_maximo || '',
          ativo: service.ativo,
        })
      } else {
        reset({
          nome: '',
          descricao: '',
          preco: '',
          categoria: '',
          tempo_estimado: '',
          horas_trabalho: undefined,
          materiais_produtos: [],
          observacoes_tecnicas: '',
          nivel_dificuldade: '',
          tempo_minimo: '',
          tempo_maximo: '',
          ativo: true,
        })
      }
    }
  }, [open, service, reset, financialSettings])

  // Custo total calculado dos materiais
  const custoTotal = materiais.reduce((acc, m) => acc + (m.preco_custo ?? 0) * m.quantidade, 0)
  const precoNum = parseFloat((preco || '0').replace(',', '.')) || 0
  const margem = precoNum - custoTotal

  const temConfigCustoFixo = !!(financialSettings?.custo_fixo_mensal && financialSettings?.servicos_esperados_mes)
  const custoFixoRateado = temConfigCustoFixo
    ? calcularRateioCustoFixo(financialSettings!.custo_fixo_mensal!, financialSettings!.servicos_esperados_mes!)
    : 0

  const calcResultado = calcularPrecoSugerido({
    custoMaterial: custoTotal,
    horas: parseFloat(calcHoras.replace(',', '.')) || 0,
    valorHora: parseFloat(calcValorHora.replace(',', '.')) || 0,
    modo: calcModo,
    margemPercentual: parseFloat(calcMargem.replace(',', '.')) || 0,
    multiplicador: parseFloat(calcMultiplicador.replace(',', '.')) || 0,
    custoFixoRateado,
  })
  // No modo "markup sobre venda", preço = custo / (1 - margem/100) — perto de
  // 100% o preço explode (ex.: 95% já multiplica o custo por 20x)
  const calcMargemMuitoAlta = calcModo === 'markup_sobre_venda' && (parseFloat(calcMargem.replace(',', '.')) || 0) >= 90

  const usarPrecoSugerido = () => {
    const valor = calcResultado.precoSugerido.toFixed(2).replace('.', ',')
    setValue('preco', valor, { shouldValidate: true })

    // Lembra o modo/parâmetro escolhido pra próxima vez — só ao aceitar a
    // sugestão (ação explícita), não a cada abertura da calculadora
    if (financialSettings) {
      updateFinancialSettings.mutate({
        organization_id: financialSettings.organization_id,
        payment_methods: financialSettings.payment_methods,
        cashier_requires_opening: financialSettings.cashier_requires_opening,
        cashier_opening_balance_required: financialSettings.cashier_opening_balance_required,
        late_fee_percentage: financialSettings.late_fee_percentage,
        interest_rate_per_month: financialSettings.interest_rate_per_month,
        expense_categories: financialSettings.expense_categories,
        income_categories: financialSettings.income_categories,
        pix_key: financialSettings.pix_key,
        show_pix_key_on_order: financialSettings.show_pix_key_on_order,
        billing_cycle_start_day: financialSettings.billing_cycle_start_day,
        valor_hora_padrao: (() => {
          const v = parseFloat(calcValorHora.replace(',', '.'))
          return isNaN(v) ? financialSettings.valor_hora_padrao : v
        })(),
        pricing_modo_padrao: calcModo,
        pricing_margem_padrao: (() => {
          const v = parseFloat(calcMargem.replace(',', '.'))
          return isNaN(v) ? financialSettings.pricing_margem_padrao : v
        })(),
        pricing_multiplicador_padrao: (() => {
          const v = parseFloat(calcMultiplicador.replace(',', '.'))
          return isNaN(v) ? financialSettings.pricing_multiplicador_padrao : v
        })(),
      })
    }
  }

  const addMaterial = () => {
    if (!selectedProductId) return
    const product = activeProducts.find(p => p.id === selectedProductId)
    if (!product) return
    // Evita duplicatas — apenas soma quantidade
    const existing = materiais.findIndex(m => m.product_id === selectedProductId)
    if (existing >= 0) {
      const updated = [...materiais]
      updated[existing] = { ...updated[existing], quantidade: updated[existing].quantidade + materialQtd }
      setMateriais(updated)
    } else {
      setMateriais([...materiais, {
        product_id: product.id,
        produto_nome: product.nome,
        quantidade: materialQtd,
        unidade: product.unidade || 'un',
        preco_custo: product.preco_custo ?? 0,
      }])
    }
    setSelectedProductId('')
    setMaterialQtd(1)
    setProductSearch('')
  }

  const removeMaterial = (index: number) => {
    setMateriais(materiais.filter((_, i) => i !== index))
  }

  const onSubmit = async (data: ServiceInput) => {
    try {
      const payload: ServiceInput = { ...data, materiais_produtos: materiais }
      if (isEditing) {
        await updateService.mutateAsync({ id: service.id, input: payload })
      } else {
        await createService.mutateAsync(payload)
      }
      onOpenChange(false)
    } catch {
      // erro já tratado pelo hook com toast
    }
  }

  const isLoading = createService.isPending || updateService.isPending

  const formatarMoeda = (valor: string) => {
    const numeros = valor.replace(/\D/g, '')
    const numero = parseFloat(numeros) / 100
    return numero.toLocaleString('pt-BR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  }

  const selectedProduct = activeProducts.find(p => p.id === selectedProductId)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-125 max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-[family-name:var(--font-cormorant)] text-[30px] font-semibold leading-tight">
            {isEditing ? 'Editar serviço' : 'Novo serviço'}
          </DialogTitle>
          <DialogDescription>
            {isEditing
              ? 'Atualize as informações do serviço'
              : 'Preencha os dados do novo serviço'}
          </DialogDescription>
        </DialogHeader>

        {!isEditing && planLimit.isFree && (planLimit.nearLimit || planLimit.atLimit) && (
          <PlanLimitBanner
            resource="serviços"
            usage={planLimit.usage}
            limit={planLimit.limit}
            atLimit={planLimit.atLimit}
          />
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="nome">
              Nome do Serviço <span className="text-destructive">*</span>
            </Label>
            <Input
              id="nome"
              placeholder="Ex: Ajuste de calça"
              {...register('nome')}
              disabled={isLoading}
            />
            {errors.nome && (
              <p className="text-sm text-destructive">{errors.nome.message}</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="descricao">Descrição</Label>
            <Textarea
              id="descricao"
              placeholder="Detalhes sobre o serviço..."
              {...register('descricao')}
              disabled={isLoading}
              rows={3}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="preco">
                Preço (R$) <span className="text-destructive">*</span>
              </Label>
              <Input
                id="preco"
                placeholder="0,00"
                inputMode="decimal"
                {...register('preco')}
                disabled={isLoading}
                onChange={(e) => {
                  const valorFormatado = formatarMoeda(e.target.value)
                  e.target.value = valorFormatado
                  register('preco').onChange(e)
                }}
              />
              {errors.preco && (
                <p className="text-sm text-destructive">{errors.preco.message}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="horas_trabalho">Horas de trabalho</Label>
              <Input
                id="horas_trabalho"
                inputMode="decimal"
                placeholder="Ex: 1,5"
                {...register('horas_trabalho', {
                  // valueAsNumber sozinho transforma campo vazio em NaN (não
                  // undefined), que passaria pela validação Zod como número
                  // inválido e seria enviado ao backend como "NaN"
                  setValueAs: (v) => (v === '' || v == null ? undefined : Number(String(v).replace(',', '.'))),
                })}
                disabled={isLoading}
              />
              {service?.tempo_estimado && service?.horas_trabalho == null && (
                <p className="text-xs text-muted-foreground">
                  Tempo cadastrado anteriormente: {service.tempo_estimado} (texto livre, mantido só como referência)
                </p>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="categoria">Categoria</Label>
            <select
              id="categoria"
              {...register('categoria')}
              disabled={isLoading}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">Selecione uma categoria</option>
              {commonCategories.map(cat => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>

          {/* Materiais e Insumos */}
          <div className="space-y-4 pt-4 border-t">
            <div className="flex items-center gap-2">
              <Package className="h-4 w-4 text-muted-foreground" />
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Materiais e custo</h3>
            </div>

            {controlaEstoque ? (
              <>
                {/* Seletor de produto */}
                <div className="flex gap-2">
                  <Popover open={productPopoverOpen} onOpenChange={setProductPopoverOpen}>
                    <PopoverTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        role="combobox"
                        className="flex-1 justify-between font-normal"
                        disabled={isLoading}
                      >
                        {selectedProduct ? selectedProduct.nome : 'Selecionar produto...'}
                        <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-72 p-0" align="start">
                      <Command>
                        <CommandInput
                          placeholder="Buscar produto..."
                          value={productSearch}
                          onValueChange={setProductSearch}
                        />
                        <CommandList>
                          <CommandEmpty>Nenhum produto encontrado.</CommandEmpty>
                          <CommandGroup>
                            {activeProducts
                              .filter(p =>
                                p.nome.toLowerCase().includes(productSearch.toLowerCase())
                              )
                              .map(p => (
                                <CommandItem
                                  key={p.id}
                                  value={p.nome}
                                  onSelect={() => {
                                    setSelectedProductId(p.id)
                                    setProductPopoverOpen(false)
                                    setProductSearch('')
                                  }}
                                >
                                  <Check
                                    className={cn(
                                      'mr-2 h-4 w-4',
                                      selectedProductId === p.id ? 'opacity-100' : 'opacity-0'
                                    )}
                                  />
                                  <span className="flex-1 truncate">{p.nome}</span>
                                  {p.preco_custo ? (
                                    <span className="text-xs text-muted-foreground ml-2">
                                      R$ {Number(p.preco_custo).toFixed(2).replace('.', ',')}
                                    </span>
                                  ) : null}
                                </CommandItem>
                              ))}
                          </CommandGroup>
                        </CommandList>
                      </Command>
                    </PopoverContent>
                  </Popover>

                  <Input
                    type="number"
                    min="0.001"
                    step="any"
                    value={materialQtd}
                    onChange={e => setMaterialQtd(parseFloat(e.target.value) || 1)}
                    className="w-20"
                    placeholder="Qtd"
                    disabled={isLoading}
                  />

                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={addMaterial}
                    disabled={!selectedProductId || isLoading}
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>

                {/* Lista de materiais adicionados */}
                {materiais.length > 0 && (
                  <div className="rounded-md border text-sm">
                    {materiais.map((m, i) => (
                      <div key={i} className="flex items-center justify-between px-3 py-2 border-b last:border-0">
                        <span className="flex-1 truncate">{m.produto_nome}</span>
                        <span className="text-muted-foreground mx-3 whitespace-nowrap">
                          {m.quantidade} {m.unidade}
                        </span>
                        {(m.preco_custo ?? 0) > 0 && (
                          <span className="text-muted-foreground text-xs mr-3 whitespace-nowrap">
                            R$ {(Number(m.preco_custo ?? 0) * m.quantidade).toFixed(2).replace('.', ',')}
                          </span>
                        )}
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6 text-destructive hover:text-destructive"
                          onClick={() => removeMaterial(i)}
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}

                {materiais.length === 0 && (
                  <p className="text-xs text-muted-foreground text-center py-2">
                    Nenhum material vinculado
                  </p>
                )}

                {/* Resumo de custo e margem */}
                <div className="flex items-center justify-between text-sm bg-muted/40 rounded-md px-3 py-2">
                  <span className="text-muted-foreground">Custo dos materiais:</span>
                  <span className="font-medium">
                    R$ {custoTotal.toFixed(2).replace('.', ',')}
                  </span>
                </div>
                {precoNum > 0 && (
                  <div className="flex items-center justify-between text-sm bg-muted/40 rounded-md px-3 py-2">
                    <span className="text-muted-foreground">Margem de lucro:</span>
                    <span className={cn('font-medium', margem < 0 ? 'text-destructive' : 'text-emerald-700 dark:text-emerald-400')}>
                      R$ {margem.toFixed(2).replace('.', ',')}
                    </span>
                  </div>
                )}
              </>
            ) : (
              <p className="text-xs text-muted-foreground">
                Ative o <strong>Controle de Estoque</strong> em Configurações → Sistema para vincular materiais do catálogo a este serviço.
              </p>
            )}
          </div>

          {/* Calculadora de preço sugerido (Pro) */}
          {!isFreePlan && (
            <div className="space-y-3 pt-4 border-t">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Calculadora de preço</h3>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="calc-horas">Horas de trabalho</Label>
                  <Input id="calc-horas" inputMode="decimal" placeholder="0" value={calcHoras}
                    onChange={(e) => setCalcHoras(e.target.value)} disabled={isLoading} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="calc-valor-hora">Valor da hora (R$)</Label>
                  <Input id="calc-valor-hora" inputMode="decimal" placeholder="0,00" value={calcValorHora}
                    onChange={(e) => setCalcValorHora(e.target.value)} disabled={isLoading} />
                </div>
              </div>

              <Tabs value={calcModo} onValueChange={(v) => setCalcModo(v as PricingMode)}>
                <TabsList>
                  <TabsTrigger value="markup_sobre_venda">Margem</TabsTrigger>
                  <TabsTrigger value="multiplicador">Multiplicador</TabsTrigger>
                  <TabsTrigger value="manual">Manual</TabsTrigger>
                </TabsList>
                <TabsContent value="markup_sobre_venda">
                  <div className="space-y-2 pt-2">
                    <Label htmlFor="calc-margem">Margem de lucro desejada (%)</Label>
                    <Input id="calc-margem" inputMode="decimal" placeholder="50" value={calcMargem}
                      onChange={(e) => setCalcMargem(e.target.value)} disabled={isLoading} />
                  </div>
                </TabsContent>
                <TabsContent value="multiplicador">
                  <div className="space-y-2 pt-2">
                    <Label htmlFor="calc-multiplicador">Multiplicador sobre o custo</Label>
                    <Input id="calc-multiplicador" inputMode="decimal" placeholder="2" value={calcMultiplicador}
                      onChange={(e) => setCalcMultiplicador(e.target.value)} disabled={isLoading} />
                  </div>
                </TabsContent>
                <TabsContent value="manual">
                  <p className="text-xs text-muted-foreground pt-2">Sem sugestão automática neste modo.</p>
                </TabsContent>
              </Tabs>

              {temConfigCustoFixo && (
                <p className="text-xs text-muted-foreground">
                  Inclui rateio de custo fixo: R$ {custoFixoRateado.toFixed(2).replace('.', ',')} por serviço (configurável em Configurações → Financeiro).
                </p>
              )}

              {calcModo !== 'manual' && (
                <>
                  <div className="flex items-center justify-between text-sm bg-muted/40 rounded-md px-3 py-2">
                    <span className="text-muted-foreground">Preço sugerido:</span>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold">R$ {calcResultado.precoSugerido.toFixed(2).replace('.', ',')}</span>
                      <Button type="button" variant="outline" size="sm" onClick={usarPrecoSugerido} disabled={isLoading}>
                        Usar
                      </Button>
                    </div>
                  </div>
                  {calcMargemMuitoAlta && (
                    <div className="flex items-start gap-2 rounded-md px-3 py-2 text-xs bg-amber-500/10 text-amber-700 dark:text-amber-400">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                      Margem muito próxima de 100% — nessa faixa o preço sugerido cresce muito rápido. Confira se não quis dizer um número menor.
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Observações Técnicas */}
          <div className="space-y-4 pt-4 border-t">
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Detalhes técnicos</h3>

            <div className="space-y-2">
              <Label htmlFor="observacoes_tecnicas">Observações Técnicas</Label>
              <Textarea
                id="observacoes_tecnicas"
                placeholder="Instruções especiais, cuidados, técnicas recomendadas..."
                {...register('observacoes_tecnicas')}
                disabled={isLoading}
                rows={3}
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-2">
                <Label htmlFor="nivel_dificuldade">Dificuldade</Label>
                <select
                  id="nivel_dificuldade"
                  {...register('nivel_dificuldade')}
                  disabled={isLoading}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">Selecione</option>
                  <option value="facil">Fácil</option>
                  <option value="medio">Médio</option>
                  <option value="dificil">Difícil</option>
                </select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="tempo_minimo">Tempo Min.</Label>
                <Input
                  id="tempo_minimo"
                  placeholder="Ex: 1h"
                  {...register('tempo_minimo')}
                  disabled={isLoading}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="tempo_maximo">Tempo Max.</Label>
                <Input
                  id="tempo_maximo"
                  placeholder="Ex: 3h"
                  {...register('tempo_maximo')}
                  disabled={isLoading}
                />
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between border-t pt-4">
            <div className="space-y-0.5">
              <Label htmlFor="ativo" className="text-base font-medium">
                Serviço Ativo
              </Label>
              <p className="text-sm text-muted-foreground">
                Serviços inativos não aparecem para novos pedidos
              </p>
            </div>
            <Switch
              id="ativo"
              checked={ativo}
              onCheckedChange={(checked) => setValue('ativo', checked)}
              disabled={isLoading}
            />
          </div>

          <div className="flex justify-end gap-3 pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isLoading}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={isLoading || (!isEditing && planLimit.atLimit)}>
              {isLoading ? 'Salvando...' : isEditing ? 'Atualizar' : 'Cadastrar'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
