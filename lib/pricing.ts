export type PricingMode = 'markup_sobre_venda' | 'multiplicador' | 'manual'

export interface PricingInput {
  custoMaterial: number
  horas: number
  valorHora: number
  modo: PricingMode
  margemPercentual?: number   // modo markup_sobre_venda (0-100)
  multiplicador?: number      // modo multiplicador (ex: 2, 2.5)
  // Rateio de custo fixo (aluguel, luz, internet...) — erro comum de
  // precificação é cobrar só material + mão de obra e nunca recuperar o
  // custo fixo do próprio negócio. Já vem dividido por serviço (ver
  // calcularRateioCustoFixo), não é o total mensal.
  custoFixoRateado?: number
}

export interface PricingResult {
  custoMaoDeObra: number
  custoFixoRateado: number
  custoTotal: number
  precoSugerido: number
  margemValor: number
  margemPercentual: number
}

/** Custo fixo mensal ÷ quantidade de serviços esperados no mês = quanto cada serviço deve carregar */
export function calcularRateioCustoFixo(custoFixoMensal: number, servicosEsperadosMes: number): number {
  if (servicosEsperadosMes <= 0) return 0
  return Math.max(0, custoFixoMensal) / servicosEsperadosMes
}

export function calcularPrecoSugerido(input: PricingInput): PricingResult {
  const custoMaoDeObra = Math.max(0, input.horas) * Math.max(0, input.valorHora)
  const custoFixoRateado = Math.max(0, input.custoFixoRateado ?? 0)
  const custoTotal = Math.max(0, input.custoMaterial) + custoMaoDeObra + custoFixoRateado

  let precoSugerido = 0
  if (input.modo === 'markup_sobre_venda') {
    const margem = Math.min(99, Math.max(0, input.margemPercentual ?? 0))
    precoSugerido = margem < 100 ? custoTotal / (1 - margem / 100) : custoTotal
  } else if (input.modo === 'multiplicador') {
    const multiplicador = Math.max(0, input.multiplicador ?? 1)
    precoSugerido = custoTotal * multiplicador
  }
  // modo 'manual' não calcula — precoSugerido fica 0, UI usa o que o usuário digitar

  const margemValor = precoSugerido - custoTotal
  const margemPercentual = precoSugerido > 0 ? (margemValor / precoSugerido) * 100 : 0

  return { custoMaoDeObra, custoFixoRateado, custoTotal, precoSugerido, margemValor, margemPercentual }
}
