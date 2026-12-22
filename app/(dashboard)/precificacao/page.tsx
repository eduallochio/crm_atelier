'use client'

import { useMemo, useState } from 'react'
import { Calculator, AlertTriangle, Save, Plus, HelpCircle, Check, ChevronsUpDown } from 'lucide-react'
import { Header } from '@/components/layouts/header'
import { HelpSectionLink } from '@/components/layouts/help-section-link'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { usePlanUsage } from '@/hooks/use-plan-usage'
import { UpgradePrompt } from '@/components/upgrade-prompt'
import { useFinancialSettings } from '@/hooks/use-settings'
import { useServices, useUpdateService } from '@/hooks/use-services'
import { useProducts, type Product } from '@/hooks/use-inventory'
import { calcularPrecoSugerido, calcularRateioCustoFixo, type PricingMode } from '@/lib/pricing'
import { cn } from '@/lib/utils'
import type { Service } from '@/lib/validations/service'

const fmt = (n: number) => `R$ ${n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const MODO_LABEL: Record<PricingMode, string> = {
  markup_sobre_venda: 'Margem sobre venda',
  multiplicador: 'Multiplicador',
  manual: 'Manual',
}

/** Margem abaixo disso é sinalizada como baixa — referência comum de ateliê, não uma regra rígida */
const MARGEM_BAIXA_LIMITE = 20

// No modo "markup sobre venda", preço = custo / (1 - margem/100) — perto de
// 100% o divisor vira quase zero e o preço explode (ex.: 95% já multiplica o
// custo por 20x). Sinaliza antes que o usuário aplique um valor absurdo sem
// perceber a origem matemática.
const MARGEM_ALTA_LIMITE = 90

interface Cenario {
  id: string
  nome: string
  custoMaterial: string
  horas: string
  valorHora: string
  modo: PricingMode
  margem: string
  multiplicador: string
}

interface MaterialResolvido {
  nome: string
  quantidade: number
  unidade: string
  precoCusto: number
}

// O custo salvo no serviço (custo_materiais) é um snapshot do preço de custo
// no momento em que o serviço foi editado pela última vez — se o produto
// teve o preço de custo atualizado depois, esse valor fica desatualizado.
// Recalcula a partir do preço de custo ATUAL de cada produto cadastrado
// vinculado, e só cai pro snapshot salvo (por item, ou no total) quando o
// serviço não tem produtos vinculados ou um produto vinculado foi excluído
// do estoque.
function resolverCustoMateriais(
  servico: Service,
  products: Product[]
): { total: number; itens: MaterialResolvido[] } {
  const materiaisProdutos = servico.materiais_produtos ?? []
  if (materiaisProdutos.length === 0) {
    return { total: servico.custo_materiais ?? 0, itens: [] }
  }
  const itens = materiaisProdutos.map((m) => {
    const produtoAtual = m.product_id ? products.find((p) => p.id === m.product_id) : null
    const precoCusto = Number(produtoAtual?.preco_custo ?? m.preco_custo ?? 0) || 0
    return {
      nome: m.produto_nome,
      quantidade: Number(m.quantidade) || 0,
      unidade: m.unidade,
      precoCusto,
    }
  })
  const total = itens.reduce((acc, m) => acc + m.precoCusto * m.quantidade, 0)
  return { total, itens }
}

function novoCenario(nome: string, base?: Partial<Cenario>): Cenario {
  return {
    id: crypto.randomUUID(),
    nome,
    custoMaterial: base?.custoMaterial ?? '',
    horas: base?.horas ?? '',
    valorHora: base?.valorHora ?? '',
    modo: base?.modo ?? 'markup_sobre_venda',
    margem: base?.margem ?? '50',
    multiplicador: base?.multiplicador ?? '2',
  }
}

/** Simulador avulso de preço — não salva nada (exceto se o usuário aplicar a um serviço de propósito) */
export default function PrecificacaoPage() {
  const { data: planData, isLoading: planLoading } = usePlanUsage()
  const { data: financialSettings } = useFinancialSettings()
  const { data: services = [] } = useServices()
  const { data: products = [] } = useProducts()
  const updateService = useUpdateService()

  const [selectedServiceId, setSelectedServiceId] = useState('')
  const [cenarios, setCenarios] = useState<Cenario[]>([novoCenario('Cenário 1')])
  const [activeCenarioId, setActiveCenarioId] = useState(cenarios[0].id)
  const [incluirCustoFixo, setIncluirCustoFixo] = useState(true)
  const [openServiceCombo, setOpenServiceCombo] = useState(false)
  const [serviceSearchValue, setServiceSearchValue] = useState('')

  const isFree = planData?.plan === 'free'
  const activeIndex = cenarios.findIndex((c) => c.id === activeCenarioId)
  const ativo = cenarios[activeIndex] ?? cenarios[0]

  const atualizarAtivo = (patch: Partial<Cenario>) => {
    setCenarios((prev) => prev.map((c) => (c.id === ativo.id ? { ...c, ...patch } : c)))
  }

  // Pré-preenche valor-hora com o padrão salvo nas configurações, só se o cenário ainda não tem valor próprio
  const valorHoraEfetivo = ativo.valorHora || (financialSettings?.valor_hora_padrao != null ? String(financialSettings.valor_hora_padrao) : '')

  const custoFixoRateado = incluirCustoFixo
    ? calcularRateioCustoFixo(financialSettings?.custo_fixo_mensal ?? 0, financialSettings?.servicos_esperados_mes ?? 0)
    : 0
  const temConfigCustoFixo = !!(financialSettings?.custo_fixo_mensal && financialSettings?.servicos_esperados_mes)

  const calcular = (c: Cenario, modo: PricingMode) => calcularPrecoSugerido({
    custoMaterial: parseFloat(c.custoMaterial.replace(',', '.')) || 0,
    horas: parseFloat(c.horas.replace(',', '.')) || 0,
    valorHora: parseFloat((c.valorHora || valorHoraEfetivo).replace(',', '.')) || 0,
    modo,
    margemPercentual: parseFloat(c.margem.replace(',', '.')) || 0,
    multiplicador: parseFloat(c.multiplicador.replace(',', '.')) || 0,
    custoFixoRateado,
  })

  const resultado = useMemo(() => calcular(ativo, ativo.modo), [ativo, valorHoraEfetivo, custoFixoRateado])

  // Comparação dos 3 modos lado a lado, com os parâmetros já informados no cenário ativo
  const comparacao = useMemo(() => (['markup_sobre_venda', 'multiplicador', 'manual'] as PricingMode[])
    .map((modo) => ({ modo, resultado: calcular(ativo, modo) })),
    [ativo, valorHoraEfetivo, custoFixoRateado])

  if (planLoading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  if (isFree) return <UpgradePrompt message="A calculadora de precificação está disponível a partir do plano Pro." />

  const aplicarServico = (id: string) => {
    setSelectedServiceId(id)
    if (!id) return
    const servico = services.find((s) => s.id === id)
    if (!servico) return

    const { total: custoAtual } = resolverCustoMateriais(servico, products)

    atualizarAtivo({
      custoMaterial: custoAtual.toFixed(2),
      // Só sobrescreve quando o serviço já tem horas cadastradas — serviços
      // sem esse dado (cadastrados antes do campo existir, ou com só o
      // antigo "tempo estimado" em texto livre) deixam o campo como está
      ...(servico.horas_trabalho != null ? { horas: String(servico.horas_trabalho) } : {}),
    })
  }

  const materiaisDetalhados = useMemo(() => {
    if (!selectedServiceId) return []
    const servico = services.find((s) => s.id === selectedServiceId)
    if (!servico) return []
    return resolverCustoMateriais(servico, products).itens
  }, [selectedServiceId, services, products])

  const adicionarCenario = () => {
    const c = novoCenario(`Cenário ${cenarios.length + 1}`, ativo)
    setCenarios((prev) => [...prev, c])
    setActiveCenarioId(c.id)
  }

  const removerCenario = (id: string) => {
    if (cenarios.length <= 1) return
    const resto = cenarios.filter((c) => c.id !== id)
    setCenarios(resto)
    if (activeCenarioId === id) setActiveCenarioId(resto[0].id)
  }

  const aplicarAoServico = async () => {
    if (!selectedServiceId) return
    const servico = services.find((s) => s.id === selectedServiceId)
    if (!servico) return
    await updateService.mutateAsync({
      id: servico.id,
      input: {
        nome: servico.nome,
        descricao: servico.descricao ?? '',
        preco: resultado.precoSugerido.toFixed(2).replace('.', ','),
        categoria: servico.categoria ?? '',
        tempo_estimado: servico.tempo_estimado ?? '',
        materiais_produtos: servico.materiais_produtos ?? [],
        observacoes_tecnicas: servico.observacoes_tecnicas ?? '',
        nivel_dificuldade: (servico.nivel_dificuldade ?? '') as '' | 'facil' | 'medio' | 'dificil',
        tempo_minimo: servico.tempo_minimo ?? '',
        tempo_maximo: servico.tempo_maximo ?? '',
        ativo: servico.ativo,
      },
    })
  }

  const margemBaixa = ativo.modo !== 'manual' && resultado.precoSugerido > 0 && resultado.margemPercentual < MARGEM_BAIXA_LIMITE
  const margemNegativa = ativo.modo !== 'manual' && resultado.margemValor < 0
  const margemMuitoAlta = ativo.modo === 'markup_sobre_venda' && (parseFloat(ativo.margem.replace(',', '.')) || 0) >= MARGEM_ALTA_LIMITE

  return (
    <div>
      <Header
        title="Precificação"
        description="Simule quanto cobrar por um serviço — nada aqui é salvo, a menos que você aplique a um serviço"
        action={<HelpSectionLink section="precificacao" />}
      />
      <div className="max-w-2xl mx-auto p-3 sm:p-6 space-y-6">
        <details className="bg-card border border-border rounded-xl p-5 group">
          <summary className="flex items-center gap-2 cursor-pointer text-sm font-semibold text-foreground select-none">
            <HelpCircle className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />
            Como funciona
          </summary>
          <div className="mt-3 space-y-2 text-sm text-muted-foreground leading-relaxed">
            <p>O preço sugerido parte do <strong>custo total</strong> (material + mão de obra + rateio de custo fixo, se configurado) e aplica um dos três jeitos de calcular:</p>
            <ul className="list-disc pl-5 space-y-1">
              <li><strong>Margem sobre venda</strong>: você diz quanto % do preço final deve ser lucro, e o sistema calcula o preço que garante essa margem.</li>
              <li><strong>Multiplicador</strong>: multiplica o custo total por um número (ex.: 2x).</li>
              <li><strong>Manual</strong>: sem sugestão — só mostra o custo total, você decide o preço.</li>
            </ul>
            <p>Use <strong>Comparar cenário</strong> para simular mais de uma situação ao mesmo tempo, e o quadro <strong>Comparar os 3 jeitos de calcular</strong> para ver as três fórmulas lado a lado antes de decidir.</p>
          </div>
        </details>

        {/* Cenários */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {cenarios.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setActiveCenarioId(c.id)}
              className={cn(
                'shrink-0 rounded-full px-3 py-1.5 text-sm border transition-colors',
                c.id === ativo.id
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-card border-border text-muted-foreground hover:text-foreground',
              )}
            >
              {c.nome}
              {cenarios.length > 1 && c.id === ativo.id && (
                <span
                  role="button"
                  tabIndex={0}
                  onClick={(e) => { e.stopPropagation(); removerCenario(c.id) }}
                  className="ml-2 opacity-70 hover:opacity-100"
                >
                  ×
                </span>
              )}
            </button>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={adicionarCenario} className="shrink-0">
            <Plus className="h-3.5 w-3.5" /> Comparar cenário
          </Button>
        </div>

        <div className="bg-card border border-border rounded-xl p-5 space-y-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Partir de um serviço já cadastrado (opcional)</h2>
          <div className="space-y-2">
            <Label htmlFor="servico-base">Serviço</Label>
            <Popover open={openServiceCombo} onOpenChange={setOpenServiceCombo}>
              <PopoverTrigger asChild>
                <Button
                  id="servico-base"
                  type="button"
                  variant="outline"
                  role="combobox"
                  aria-expanded={openServiceCombo}
                  className="w-full justify-between font-normal"
                >
                  {selectedServiceId
                    ? services.find((s) => s.id === selectedServiceId)?.nome ?? 'Nenhum — preencher manualmente'
                    : 'Nenhum — preencher manualmente'}
                  <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" aria-hidden="true" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
                <Command shouldFilter={false}>
                  <CommandInput
                    placeholder="Buscar serviço..."
                    value={serviceSearchValue}
                    onValueChange={setServiceSearchValue}
                  />
                  <CommandList>
                    <CommandEmpty>Nenhum serviço encontrado.</CommandEmpty>
                    <CommandGroup>
                      <CommandItem
                        value=""
                        onSelect={() => {
                          aplicarServico('')
                          setOpenServiceCombo(false)
                          setServiceSearchValue('')
                        }}
                      >
                        <Check className={cn('mr-2 h-4 w-4', !selectedServiceId ? 'opacity-100' : 'opacity-0')} aria-hidden="true" />
                        Nenhum — preencher manualmente
                      </CommandItem>
                      {services
                        .filter((s) =>
                          serviceSearchValue === '' ||
                          s.nome.toLowerCase().includes(serviceSearchValue.toLowerCase()) ||
                          s.categoria?.toLowerCase().includes(serviceSearchValue.toLowerCase())
                        )
                        .map((s) => (
                          <CommandItem
                            key={s.id}
                            value={s.id}
                            onSelect={() => {
                              aplicarServico(s.id)
                              setOpenServiceCombo(false)
                              setServiceSearchValue('')
                            }}
                          >
                            <Check className={cn('mr-2 h-4 w-4', selectedServiceId === s.id ? 'opacity-100' : 'opacity-0')} aria-hidden="true" />
                            <div className="flex flex-col">
                              <span>{s.nome}</span>
                              <span className="text-xs text-muted-foreground">
                                R$ {Number(s.preco).toFixed(2)}
                                {s.categoria && ` • ${s.categoria}`}
                              </span>
                            </div>
                          </CommandItem>
                        ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
            {selectedServiceId && (
              <p className="text-xs text-muted-foreground">
                Custo de material preenchido a partir do preço de custo atual dos produtos vinculados a este serviço. Horas e valor-hora continuam livres para ajustar.
              </p>
            )}
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl p-5 space-y-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Custos</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-2">
              <Label htmlFor="custo-material">Custo do material (R$)</Label>
              <Input id="custo-material" inputMode="decimal" placeholder="0,00" value={ativo.custoMaterial}
                onChange={(e) => atualizarAtivo({ custoMaterial: e.target.value })} />
              {materiaisDetalhados.length > 0 && (
                <div className="space-y-0.5 pt-1">
                  {materiaisDetalhados.map((m, i) => (
                    <div key={`${m.nome}-${i}`} className="flex items-center justify-between text-xs text-muted-foreground">
                      <span className="truncate">{m.nome} ({m.quantidade}{m.unidade})</span>
                      <span className="shrink-0 tabular-nums">{fmt(m.precoCusto * m.quantidade)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="horas">Horas de trabalho</Label>
              <Input id="horas" inputMode="decimal" placeholder="0" value={ativo.horas}
                onChange={(e) => atualizarAtivo({ horas: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="valor-hora">Valor da hora (R$)</Label>
              <Input id="valor-hora" inputMode="decimal" placeholder="0,00" value={valorHoraEfetivo}
                onChange={(e) => atualizarAtivo({ valorHora: e.target.value })} />
            </div>
          </div>

          {temConfigCustoFixo ? (
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input type="checkbox" checked={incluirCustoFixo} onChange={(e) => setIncluirCustoFixo(e.target.checked)} />
              <span>Incluir rateio de custo fixo ({fmt(calcularRateioCustoFixo(financialSettings!.custo_fixo_mensal!, financialSettings!.servicos_esperados_mes!))} por serviço)</span>
            </label>
          ) : (
            <p className="text-xs text-muted-foreground">
              Configure as despesas fixas em Configurações → Financeiro para incluir automaticamente o rateio de aluguel, luz e outras despesas no cálculo.
            </p>
          )}
        </div>

        <div className="bg-card border border-border rounded-xl p-5 space-y-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Como calcular o preço</h2>
          <Tabs value={ativo.modo} onValueChange={(v) => atualizarAtivo({ modo: v as PricingMode })}>
            <TabsList>
              <TabsTrigger value="markup_sobre_venda">Margem sobre venda</TabsTrigger>
              <TabsTrigger value="multiplicador">Multiplicador</TabsTrigger>
              <TabsTrigger value="manual">Manual</TabsTrigger>
            </TabsList>
            <TabsContent value="markup_sobre_venda">
              <div className="space-y-2 pt-2">
                <Label htmlFor="margem">Margem de lucro desejada (% do preço final)</Label>
                <Input id="margem" inputMode="decimal" placeholder="50" value={ativo.margem}
                  onChange={(e) => atualizarAtivo({ margem: e.target.value })} />
                <p className="text-xs text-muted-foreground">Ex.: 50% significa que metade do preço de venda é lucro.</p>
              </div>
            </TabsContent>
            <TabsContent value="multiplicador">
              <div className="space-y-2 pt-2">
                <Label htmlFor="multiplicador">Multiplicador sobre o custo</Label>
                <Input id="multiplicador" inputMode="decimal" placeholder="2" value={ativo.multiplicador}
                  onChange={(e) => atualizarAtivo({ multiplicador: e.target.value })} />
                <p className="text-xs text-muted-foreground">Ex.: 2x significa cobrar o dobro do custo total.</p>
              </div>
            </TabsContent>
            <TabsContent value="manual">
              <p className="text-xs text-muted-foreground pt-2">Sem sugestão automática — use este modo só para ver o custo total e decidir o preço você mesma.</p>
            </TabsContent>
          </Tabs>
        </div>

        <div className="bg-card border border-border rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Calculator className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Resultado</h2>
          </div>
          <div className="space-y-2 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Custo de mão de obra:</span>
              <span className="font-medium">{fmt(resultado.custoMaoDeObra)}</span>
            </div>
            {resultado.custoFixoRateado > 0 && (
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Rateio de custo fixo:</span>
                <span className="font-medium">{fmt(resultado.custoFixoRateado)}</span>
              </div>
            )}
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Custo total:</span>
              <span className="font-medium">{fmt(resultado.custoTotal)}</span>
            </div>
            {ativo.modo !== 'manual' && (
              <>
                <div className="flex items-center justify-between pt-2 border-t border-border">
                  <span className="text-muted-foreground">Margem:</span>
                  <span className={cn(
                    'font-medium',
                    margemNegativa ? 'text-destructive' : margemBaixa ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400',
                  )}>
                    {fmt(resultado.margemValor)} ({resultado.margemPercentual.toFixed(1)}%)
                  </span>
                </div>
                {(margemNegativa || margemBaixa || margemMuitoAlta) && (
                  <div className={cn(
                    'flex items-start gap-2 rounded-md px-3 py-2 text-xs',
                    margemNegativa ? 'bg-destructive/10 text-destructive' : 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
                  )}>
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                    {margemNegativa
                      ? 'O preço sugerido não cobre o custo total — esse cenário dá prejuízo.'
                      : margemMuitoAlta
                        ? 'Margem muito próxima de 100% — nessa faixa o preço sugerido cresce muito rápido. Confira se não quis dizer um número menor.'
                        : `Margem abaixo de ${MARGEM_BAIXA_LIMITE}% — pode ser baixa para cobrir imprevistos.`}
                  </div>
                )}
                <div className="flex items-center justify-between text-base pt-2 border-t border-border">
                  <span className="font-semibold">Preço sugerido:</span>
                  <span className="font-bold text-lg">{fmt(resultado.precoSugerido)}</span>
                </div>
              </>
            )}
          </div>

          {selectedServiceId && ativo.modo !== 'manual' && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full"
              onClick={aplicarAoServico}
              disabled={updateService.isPending}
            >
              <Save className="h-3.5 w-3.5" />
              Aplicar este preço ao serviço selecionado
            </Button>
          )}
        </div>

        {/* Comparação dos 3 modos lado a lado */}
        <div className="bg-card border border-border rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Comparar os 3 jeitos de calcular</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {comparacao.map(({ modo, resultado: r }) => (
              <div
                key={modo}
                className={cn(
                  'rounded-lg border p-3 space-y-1',
                  modo === ativo.modo ? 'border-primary bg-primary/5' : 'border-border',
                )}
              >
                <p className="text-xs font-medium text-muted-foreground">{MODO_LABEL[modo]}</p>
                {modo === 'manual' ? (
                  <p className="text-sm text-muted-foreground">Custo total: {fmt(r.custoTotal)}</p>
                ) : (
                  <>
                    <p className="text-lg font-bold">{fmt(r.precoSugerido)}</p>
                    <p className="text-xs text-muted-foreground">Margem: {r.margemPercentual.toFixed(1)}%</p>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
