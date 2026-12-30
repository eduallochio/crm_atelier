'use client'

import { useState, useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'next/navigation'
import {
  CheckCircle2, Zap, Crown, ArrowUpCircle, ExternalLink,
  Loader2, CreditCard, Calendar, Shield, Tag, X, Check,
  QrCode, RefreshCw, AlertTriangle, MessageCircle, Copy,
} from 'lucide-react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { PlanCelebration, clearProPending, markProPending } from '@/components/subscription/plan-celebration'
import { PixPayment } from '@/components/subscription/pix-payment'
import { CardForm, EMPTY_CARD, splitExpiry, validateCard, type CardData, type CardErrors } from '@/components/subscription/card-form'
import { renewalLabel } from '@/lib/utils/subscription'
import { readPendingCoupon, clearPendingCoupon } from '@/lib/utils/pending-coupon'
import { format } from 'date-fns'
import { ptBR } from 'date-fns/locale'

type PlanUsage = {
  plan:           string
  clients_count:  number
  orders_count:   number
  users_count:    number
  services_count: number
  limits: {
    max_clients:  number
    max_orders:   number
    max_users:    number
    max_services: number
  }
}

type DbPlan = {
  id:           string
  slug:         string
  name:         string
  price:        number
  price_annual: number | null
  annual_note:  string | null
  badge:        string | null
  is_featured:  boolean
  features:     { text: string; included: boolean }[]
  cta_text:     string
}

type CouponResult = {
  valid:           boolean
  code?:           string
  description?:    string
  discount_type?:  string
  discount_value?: number
  discount_amount?: number
  bonus_cycles?:   number
  base_price?:     number
  final_price?:    number
  error?:          string
}

type BillingType = 'PIX' | 'CREDIT_CARD' | 'PIX_MANUAL'

// Chave Pix de recebimento direto (CNPJ de Eduardo) — usada só na opção
// "Pix direto" quando a assinante prefere transferir e enviar o
// comprovante por WhatsApp em vez de usar o checkout automático (que
// depende da conta Asaas ter a chave Pix vinculada, o que falha
// periodicamente — ver admin_error_logs e lib/plan-limits.ts LIFETIME_CNPJS).
const MANUAL_PIX_CNPJ = '33065719000160'
const MANUAL_PIX_CNPJ_FORMATTED = '33.065.719/0001-60'

const PLAN_STYLE: Record<string, { icon: React.ElementType; color: string; badge: string }> = {
  free: {
    icon: Zap,
    color: 'border-gray-200 dark:border-gray-700',
    badge: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300',
  },
  pro: {
    icon: Crown,
    color: 'border-[#c8714a] dark:border-[#c8714a]',
    badge: 'bg-[#c8714a]/10 text-[#c8714a]',
  },
}

const BILLING_OPTIONS: { value: BillingType; label: string; icon: React.ElementType }[] = [
  { value: 'PIX',         label: 'PIX',              icon: QrCode        },
  { value: 'CREDIT_CARD', label: 'Cartão de crédito', icon: CreditCard    },
  { value: 'PIX_MANUAL',  label: 'Pix direto',        icon: MessageCircle },
]

function fmtPrice(price: number) {
  if (price === 0) return 'R$ 0'
  return price.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function pct(used: number, max: number) {
  return Math.min(Math.round((used / max) * 100), 100)
}

export function SubscriptionSettingsForm() {
  const queryClient  = useQueryClient()
  const searchParams = useSearchParams()
  // comemoração depois do PIX pago na própria janela (cartão e 3DS: ProCelebrationWatcher)
  const [celebrate, setCelebrate] = useState(false)
  // cartão aprovado: espera o Asaas confirmar para comemorar
  const [confirmingCard, setConfirmingCard] = useState(false)
  const [confirmingCardSlow, setConfirmingCardSlow] = useState(false)

  // Se a confirmação do Asaas demorar demais (cartão recusado silenciosamente,
  // instabilidade), avisa o usuário em vez de deixar girando pra sempre
  useEffect(() => {
    if (!confirmingCard) {
      setConfirmingCardSlow(false)
      return
    }
    const timer = setTimeout(() => setConfirmingCardSlow(true), 3 * 60_000)
    return () => clearTimeout(timer)
  }, [confirmingCard])

  // Detecta retorno após autenticação 3DS do banco
  useEffect(() => {
    const payment = searchParams.get('payment')
    if (payment === 'confirmed') {
      markProPending()
      queryClient.invalidateQueries({ queryKey: ['plan-usage'] })
      queryClient.invalidateQueries({ queryKey: ['subscription-info'] })
      queryClient.invalidateQueries({ queryKey: ['me'] }) // selo FREE/PRO da barra lateral
      // Limpa o parâmetro da URL sem recarregar a página
      const url = new URL(window.location.href)
      url.searchParams.delete('payment')
      window.history.replaceState({}, '', url.toString())
    } else if (payment === 'pending') {
      markProPending()
      toast.info('Aguardando a confirmação do banco. Assim que confirmar, seu plano vira Pro e avisamos aqui no sistema.')
      const url = new URL(window.location.href)
      url.searchParams.delete('payment')
      window.history.replaceState({}, '', url.toString())
    }
  }, [searchParams, queryClient])

  const [showCheckout, setShowCheckout] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [billingType, setBillingType] = useState<BillingType>('PIX')
  const [cycle, setCycle] = useState<'MONTHLY' | 'YEARLY'>('MONTHLY')
  const [couponCode, setCouponCode] = useState('')
  const [couponResult, setCouponResult] = useState<CouponResult | null>(null)
  const [validatingCoupon, setValidatingCoupon] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [upgradingCycle, setUpgradingCycle] = useState(false)
  const [pixData, setPixData] = useState<{ encodedImage: string; payload: string; expirationDate: string } | null>(null)
  const [pixUnavailable, setPixUnavailable] = useState(false)
  const [autoLaunch, setAutoLaunch] = useState(false)
  const [savingAutoLaunch, setSavingAutoLaunch] = useState(false)

  // Parcelamento (apenas anual + cartão)
  const [installments, setInstallments] = useState(3)

  // Dados do cartão (os erros só aparecem depois da 1ª tentativa de assinar e somem conforme corrige)
  const [card, setCard] = useState<CardData>(EMPTY_CARD)
  const [cardErrors, setCardErrors] = useState<CardErrors>({})
  const [cardTried, setCardTried] = useState(false)
  const changeCard = (next: CardData) => {
    setCard(next)
    if (cardTried) setCardErrors(validateCard(next))
  }

  // Trocar forma de pagamento (BOLETO <-> CREDIT_CARD) — só pra quem já é
  // Pro com assinatura ativa não-PIX. Reaproveita CardForm/validateCard
  // acima para o caso cartão.
  const [showPaymentMethodForm, setShowPaymentMethodForm] = useState(false)
  const [newBillingType, setNewBillingType] = useState<'BOLETO' | 'CREDIT_CARD'>('BOLETO')
  const [pmCard, setPmCard] = useState<CardData>(EMPTY_CARD)
  const [pmCardErrors, setPmCardErrors] = useState<CardErrors>({})
  const [pmCardTried, setPmCardTried] = useState(false)
  const changePmCard = (next: CardData) => {
    setPmCard(next)
    if (pmCardTried) setPmCardErrors(validateCard(next))
  }
  const [changingPaymentMethod, setChangingPaymentMethod] = useState(false)

  const { data: usage, isLoading: loadingUsage } = useQuery<PlanUsage>({
    queryKey: ['plan-usage'],
    queryFn: async () => {
      const res = await fetch('/api/plan-usage')
      if (!res.ok) return null
      return res.json()
    },
    // Enquanto espera o Asaas confirmar o cartão, verifica periodicamente —
    // sem isso, a tela só saberia que o plano virou Pro se o usuário recarregar
    refetchInterval: confirmingCard ? 5_000 : false,
  })

  const { data: subscriptionInfo } = useQuery<{ plan: string; status: string | null; next_due_date: string | null; cycle?: string; value?: number; billing_type?: string | null; first_payment_confirmed_at?: string | null; in_bonus_window?: boolean }>({
    queryKey: ['subscription-info'],
    queryFn: async () => {
      const res = await fetch('/api/subscription')
      if (!res.ok) return null
      return res.json()
    },
    staleTime: 60_000,
  })

  const { data: dbPlans = [], isLoading: loadingPlans } = useQuery<DbPlan[]>({
    queryKey: ['plans-public'],
    queryFn: async () => {
      const res = await fetch('/api/plans')
      if (!res.ok) return []
      return res.json()
    },
  })

  const currentPlan = usage?.plan ?? 'free'
  const isPro = currentPlan === 'pro'

  // Cupom vindo de /promo (salvo no navegador ao clicar em "Assinar agora"):
  // abre o checkout do Pro e já aplica o cupom automaticamente, uma única
  // vez por carregamento da página. Só se aplica à 1ª assinatura — alguém
  // que já foi Pro alguma vez (currentPlan !== 'free') não deve ter esse
  // fluxo disparado de novo.
  const appliedPendingCoupon = useRef(false)
  useEffect(() => {
    if (appliedPendingCoupon.current) return
    if (loadingUsage) return // espera saber o plano atual antes de decidir
    appliedPendingCoupon.current = true
    if (currentPlan !== 'free') return
    const pending = readPendingCoupon()
    if (!pending) return
    clearPendingCoupon()
    setCouponCode(pending)
    setShowCheckout(true)
    validateCoupon(pending)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadingUsage, currentPlan])

  // Preferência: lançar assinatura no financeiro
  const { data: financialSettings } = useQuery<{ autoLaunchSubscription?: boolean } | null>({
    queryKey: ['financial-settings-subscription'],
    queryFn: async () => {
      const res = await fetch('/api/settings/financial')
      if (!res.ok) return null
      return res.json()
    },
    enabled: isPro,
  })

  useEffect(() => {
    if (financialSettings?.autoLaunchSubscription !== undefined) {
      setAutoLaunch(financialSettings.autoLaunchSubscription)
    }
  }, [financialSettings])

  // Nome da organização (pra mensagem do WhatsApp do Pix manual) — mesma
  // queryKey já usada pela sidebar, reaproveita o cache em vez de refetch
  const { data: me } = useQuery<{ organizationName?: string }>({
    queryKey: ['me'],
    queryFn: async () => {
      const res = await fetch('/api/me')
      if (!res.ok) return null
      return res.json()
    },
    staleTime: 5 * 60 * 1000,
  })

  // Número de WhatsApp de suporte (configurado em /admin/settings) — só
  // buscado quando a assinante escolhe a opção de Pix manual
  const { data: supportWhatsapp, isLoading: loadingWhatsapp } = useQuery<{ phone: string | null }>({
    queryKey: ['support-whatsapp'],
    queryFn: async () => {
      const res = await fetch('/api/support-whatsapp')
      if (!res.ok) return { phone: null }
      return res.json()
    },
    enabled: billingType === 'PIX_MANUAL',
    staleTime: 10 * 60 * 1000,
  })

  async function saveAutoLaunch(value: boolean) {
    setSavingAutoLaunch(true)
    setAutoLaunch(value)
    try {
      const res = await fetch('/api/settings/financial', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ autoLaunchSubscription: value }),
      })
      if (!res.ok) throw new Error('Erro ao salvar')
    } catch {
      setAutoLaunch(!value)
      toast.error('Erro ao salvar preferência')
    } finally {
      setSavingAutoLaunch(false)
    }
  }

  const proPlan        = dbPlans.find(p => p.slug === 'pro')
  const monthlyPrice   = proPlan?.price ?? 0
  // Anual 1x: preço com desconto (price_annual). Anual parcelado: preço cheio (12x mensal)
  const annualPrice1x  = proPlan?.price_annual ?? monthlyPrice * 10
  const annualPriceFull = Math.round(monthlyPrice * 12 * 100) / 100

  // Parcelamento: anual + cartão usa installments escolhido; demais sempre 1x
  const activeInstallments = billingType === 'CREDIT_CARD' && cycle === 'YEARLY' ? installments : 1

  // Preço base: anual parcelado usa valor cheio; anual 1x usa desconto; mensal sempre mensal
  const basePrice =
    cycle === 'MONTHLY' ? monthlyPrice :
    activeInstallments > 1 ? annualPriceFull :
    annualPrice1x

  const finalPrice       = couponResult?.valid ? (couponResult.final_price ?? basePrice) : basePrice
  // Valor por parcela sem juros
  const installmentValue = activeInstallments > 1 ? Math.ceil((finalPrice / activeInstallments) * 100) / 100 : finalPrice

  // code vem por parâmetro (em vez de ler couponCode do state) para o
  // preenchimento automático do cupom vindo de /promo poder chamar esta
  // função sem esperar um re-render — setCouponCode + validateCoupon() em
  // sequência leria o valor antigo de couponCode (stale closure)
  async function validateCoupon(code = couponCode) {
    if (!code.trim()) return
    setValidatingCoupon(true)
    setCouponResult(null)
    try {
      const res = await fetch('/api/coupons/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, plan: 'pro', cycle }),
      })
      const data: CouponResult = await res.json()
      setCouponResult(data)
      if (data.valid) {
        const bonus = data.bonus_cycles ?? 0
        toast.success(
          bonus > 0 && (data.discount_amount ?? 0) === 0
            ? `Cupom aplicado! +${bonus} ${bonus === 1 ? 'mês extra' : 'meses extras'} de acesso.`
            : `Cupom aplicado! Desconto de ${fmtPrice(data.discount_amount ?? 0)}`
        )
      } else {
        toast.error(data.error ?? 'Cupom inválido')
      }
    } catch {
      toast.error('Erro ao validar cupom')
    } finally {
      setValidatingCoupon(false)
    }
  }

  function removeCoupon() {
    setCouponCode('')
    setCouponResult(null)
  }

  async function handleCancel() {
    setCancelling(true)
    try {
      const res = await fetch('/api/subscription/cancel', { method: 'POST' })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? 'Erro ao cancelar')
      toast.success('Assinatura cancelada. Seu plano voltou para Free.')
      queryClient.invalidateQueries({ queryKey: ['plan-usage'] })
      queryClient.invalidateQueries({ queryKey: ['subscription-info'] })
      queryClient.invalidateQueries({ queryKey: ['me'] }) // selo FREE/PRO da barra lateral
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setCancelling(false)
    }
  }

  async function handleCheckout() {
    if (billingType === 'CREDIT_CARD') {
      const errs = validateCard(card)
      setCardTried(true)
      setCardErrors(errs)
      if (Object.keys(errs).length > 0) {
        // leva a pessoa (e o leitor de tela) direto ao primeiro campo com problema
        requestAnimationFrame(() => document.querySelector<HTMLInputElement>('[data-card-form] [aria-invalid="true"]')?.focus())
        return
      }
    }

    setSubmitting(true)
    try {
      const { month: expiryMonth, year: expiryYear } = splitExpiry(card.expiry)
      const isCard = billingType === 'CREDIT_CARD'

      const res = await fetch('/api/checkout/asaas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          billing_type:       billingType,
          cycle,
          plan:               'pro',
          coupon_code:        couponResult?.valid ? couponCode : undefined,
          installment_count:  activeInstallments > 1 ? activeInstallments : undefined,
          // sem juros → enviamos o valor por parcela; com juros → Asaas calcula
          installment_value:  activeInstallments > 1 && activeInstallments <= 3 ? installmentValue : undefined,
          card_holder_name:   isCard ? card.holderName.trim() : undefined,
          card_number:        isCard ? card.number.replace(/\s/g, '') : undefined,
          card_expiry_month:  isCard ? expiryMonth : undefined,
          card_expiry_year:   isCard ? expiryYear : undefined,  // sempre com 4 dígitos (MM/AA vira 20AA)
          card_ccv:           isCard ? card.ccv : undefined,
          card_holder_cpf:         isCard ? card.cpf : undefined,
          card_holder_phone:       isCard ? card.phone : undefined,
          card_holder_postal_code:    isCard ? card.postalCode : undefined,
          card_holder_address_number: isCard ? card.addressNumber.trim() : undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        const error = new Error(data.error ?? 'Erro ao processar pagamento')
        ;(error as Error & { errorData?: typeof data }).errorData = data
        throw error
      }

      if (billingType === 'PIX') {
        if (data.pix_qr_code) {
          setPixData(data.pix_qr_code)
        } else {
          markProPending()
          toast.success('Assinatura criada! Escaneie o QR code PIX para concluir o pagamento.')
        }
      } else {
        // o plano vira Pro quando o Asaas confirmar a cobrança (segundos); a comemoração vem aí
        markProPending()
        setConfirmingCard(true)
        queryClient.invalidateQueries({ queryKey: ['plan-usage'] })
        queryClient.invalidateQueries({ queryKey: ['subscription-info'] })
        queryClient.invalidateQueries({ queryKey: ['me'] }) // selo FREE/PRO da barra lateral
        setShowCheckout(false)
      }
    } catch (err) {
      const errorData = (err as Error & { errorData?: { error_code?: string } }).errorData
      if (errorData?.error_code === 'PIX_UNAVAILABLE') {
        // Conta Asaas com chave Pix temporariamente sem vinculação (ver
        // admin_error_logs) — em vez de só trocar sozinho pro cartão (o que
        // faz a cliente perder a opção de pagar à vista sem cartão), mostra
        // um aviso oferecendo as duas saídas: cartão (automático) ou Pix
        // direto (chave manual já existente, liberação manual pelo Eduardo)
        setPixUnavailable(true)
        setBillingType('CREDIT_CARD')
      } else {
        toast.error((err as Error).message)
      }
    } finally {
      setSubmitting(false)
    }
  }

  async function handleUpgradeCycle() {
    if (!confirm('Migrar para o plano Anual agora? O valor de R$ 498/ano será cobrado no próximo vencimento.')) return
    setUpgradingCycle(true)
    try {
      const res = await fetch('/api/subscription/upgrade', { method: 'POST' })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? 'Erro ao atualizar ciclo')
      toast.success('Assinatura migrada para Anual com sucesso!')
      queryClient.invalidateQueries({ queryKey: ['subscription-info'] })
      queryClient.invalidateQueries({ queryKey: ['me'] }) // selo FREE/PRO da barra lateral
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setUpgradingCycle(false)
    }
  }

  async function handleChangePaymentMethod() {
    if (newBillingType === 'CREDIT_CARD') {
      const errs = validateCard(pmCard)
      setPmCardTried(true)
      setPmCardErrors(errs)
      if (Object.keys(errs).length > 0) {
        requestAnimationFrame(() => document.querySelector<HTMLInputElement>('[data-pm-card-form] [aria-invalid="true"]')?.focus())
        return
      }
    }
    setChangingPaymentMethod(true)
    try {
      const { month: expiryMonth, year: expiryYear } = splitExpiry(pmCard.expiry)
      const isCard = newBillingType === 'CREDIT_CARD'
      const res = await fetch('/api/subscription/payment-method', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          billing_type: newBillingType,
          card_holder_name:   isCard ? pmCard.holderName.trim() : undefined,
          card_number:        isCard ? pmCard.number.replace(/\s/g, '') : undefined,
          card_expiry_month:  isCard ? expiryMonth : undefined,
          card_expiry_year:   isCard ? expiryYear : undefined,
          card_ccv:           isCard ? pmCard.ccv : undefined,
          card_holder_cpf:         isCard ? pmCard.cpf : undefined,
          card_holder_phone:       isCard ? pmCard.phone : undefined,
          card_holder_postal_code:    isCard ? pmCard.postalCode : undefined,
          card_holder_address_number: isCard ? pmCard.addressNumber.trim() : undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? 'Erro ao trocar a forma de pagamento')
      toast.success('Forma de pagamento atualizada! Se já houver uma cobrança gerada para o ciclo atual, ela continua valendo como estava — a troca vale a partir do próximo ciclo.', { duration: 7000 })
      setShowPaymentMethodForm(false)
      setPmCard(EMPTY_CARD); setPmCardErrors({}); setPmCardTried(false)
      queryClient.invalidateQueries({ queryKey: ['subscription-info'] })
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setChangingPaymentMethod(false)
    }
  }

  const isOverdue = isPro && subscriptionInfo?.status === 'overdue'
  // PIX nunca tem subscription real no Asaas (é cobrança avulsa via cron) —
  // troca de forma de pagamento fica restrita a BOLETO/CREDIT_CARD
  const canChangePaymentMethod = isPro && !isOverdue && subscriptionInfo?.billing_type && subscriptionInfo.billing_type !== 'PIX'

  // PIX confirmado: fecha o checkout e comemora
  const handlePixPaid = () => {
    clearProPending()
    queryClient.invalidateQueries({ queryKey: ['plan-usage'] })
    queryClient.invalidateQueries({ queryKey: ['subscription-info'] })
    queryClient.invalidateQueries({ queryKey: ['me'] }) // selo FREE/PRO da barra lateral
    setShowCheckout(false)
    setPixData(null)
    setCelebrate(true)
  }

  return (
    <div className="space-y-8">
      <PlanCelebration open={celebrate} onClose={() => setCelebrate(false)} />

      {/* Banner de inadimplência */}
      {isOverdue && (
        <div className="rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-4 flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 text-red-500 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-red-700 dark:text-red-400 text-sm">Pagamento pendente</p>
            <p className="text-sm text-red-600 dark:text-red-300 mt-0.5">
              Há uma cobrança em atraso na sua assinatura Pro. Regularize o pagamento para evitar a suspensão do plano.
            </p>
            <a
              href="https://www.asaas.com"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-sm font-medium text-red-700 dark:text-red-400 underline mt-2"
            >
              Regularizar pagamento <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      )}

      {/* Banner de migração para Anual — só para Pro Mensal sem inadimplência.
          Enquanto durar o bônus de 60 dias da 1ª assinatura, a migração fica
          bloqueada (ver /api/subscription/upgrade) — migrar agora trocaria o
          valor pro anual cheio já na data do fim do bônus, perdendo a promoção */}
      {isPro && subscriptionInfo?.cycle === 'MONTHLY' && !isOverdue && subscriptionInfo?.in_bonus_window && (
        <div className="rounded-xl border border-[#c8714a]/30 bg-[#c8714a]/5 p-4 flex items-start gap-3">
          <Crown className="h-5 w-5 text-[#c8714a] shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-foreground text-sm">Você está no período promocional de 60 dias</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              A migração para o plano Anual fica disponível assim que esse período terminar.
            </p>
          </div>
        </div>
      )}
      {isPro && subscriptionInfo?.cycle === 'MONTHLY' && !isOverdue && !subscriptionInfo?.in_bonus_window && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-4 flex items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <RefreshCw className="h-5 w-5 text-emerald-500 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-emerald-700 dark:text-emerald-400 text-sm">Economize 2 meses migrando para o plano Anual</p>
              <p className="text-xs text-emerald-600 dark:text-emerald-500 mt-0.5">
                De R$ 49,90/mês para R$ 498/ano — pague 10, use 12.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="shrink-0 border-emerald-400 text-emerald-700 hover:bg-emerald-100 dark:text-emerald-400 dark:border-emerald-700 dark:hover:bg-emerald-950"
            disabled={upgradingCycle}
            onClick={handleUpgradeCycle}
          >
            {upgradingCycle ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Migrar para Anual'}
          </Button>
        </div>
      )}

      {/* Plano atual */}
      <div className="rounded-2xl border border-border bg-card p-6">
        <div className="flex items-start justify-between mb-4">
          <div>
            <h3 className="text-lg font-semibold text-foreground">Plano atual</h3>
            <p className="text-sm text-muted-foreground mt-0.5">
              {isOverdue ? 'Plano Pro — pagamento em atraso' : isPro ? 'Você está no plano Pro' : 'Você está no plano Gratuito'}
            </p>
            {isPro && subscriptionInfo?.next_due_date && (
              <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
                <RefreshCw className="h-3 w-3" />
                Próxima renovação: {new Date(subscriptionInfo.next_due_date + 'T12:00:00').toLocaleDateString('pt-BR')}
                {subscriptionInfo.value ? ` · ${fmtPrice(subscriptionInfo.value)}` : ''}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            <span className={cn('text-xs font-bold px-3 py-1 rounded-full uppercase tracking-wide',
              isOverdue  ? 'bg-red-100 text-red-600 dark:bg-red-950 dark:text-red-400' :
              isPro      ? 'bg-[#c8714a]/10 text-[#c8714a]' :
                           'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300'
            )}>
              {isOverdue ? 'Em atraso' : isPro ? 'Pro' : 'Free'}
            </span>
            {isPro && subscriptionInfo?.next_due_date && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="ghost" size="sm" className="text-xs text-muted-foreground hover:text-red-500 h-7 px-2">
                    Cancelar plano
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle className="flex items-center gap-2">
                      <AlertTriangle className="h-5 w-5 text-red-500" />
                      Cancelar assinatura Pro?
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                      Sua conta voltará imediatamente para o plano <strong>Free</strong> com os limites reduzidos
                      (50 clientes, 20 serviços, 100 ordens). Dados existentes não serão excluídos,
                      mas você perderá acesso aos módulos exclusivos.
                      <br /><br />
                      Esta ação não pode ser desfeita sem uma nova assinatura.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Manter plano Pro</AlertDialogCancel>
                    <AlertDialogAction
                      className="bg-red-600 hover:bg-red-700 text-white"
                      onClick={handleCancel}
                      disabled={cancelling}
                    >
                      {cancelling && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                      Sim, cancelar
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </div>
        </div>

        {loadingUsage ? (
          <div className="flex items-center gap-2 text-muted-foreground text-sm">
            <Loader2 className="h-4 w-4 animate-spin" />
            Carregando uso...
          </div>
        ) : usage ? (
          <div className="space-y-4">
            {[
              { label: 'Clientes',  used: usage.clients_count,  max: usage.limits.max_clients  },
              { label: 'Serviços',  used: usage.services_count, max: usage.limits.max_services },
              { label: 'Ordens',    used: usage.orders_count,   max: usage.limits.max_orders   },
              { label: 'Usuários',  used: usage.users_count,    max: usage.limits.max_users    },
            ].map(({ label, used, max }) => {
              const unlimited = max >= 999999
              const p = unlimited ? Math.min((used / 100) * 10, 30) : pct(used, max)
              return (
                <div key={label}>
                  <div className="flex justify-between text-sm mb-1.5">
                    <span className="text-muted-foreground">{label}</span>
                    <span className={cn('font-medium', !unlimited && p >= 90 ? 'text-red-500' : !unlimited && p >= 70 ? 'text-amber-500' : 'text-foreground')}>
                      {used} / {unlimited ? 'Ilimitado' : max}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-muted overflow-hidden">
                    <div
                      className={cn('h-full rounded-full transition-all', !unlimited && p >= 90 ? 'bg-red-500' : !unlimited && p >= 70 ? 'bg-amber-500' : 'bg-[#c8714a]')}
                      style={{ width: `${p}%` }}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        ) : null}
      </div>

      {/* Resumo compacto para quem já é Pro — substitui os cards de comparação */}
      {!showCheckout && isPro && (
        <div className="rounded-2xl border border-[#c8714a]/30 bg-[#c8714a]/5 p-5 flex items-center gap-4">
          <div className="p-2.5 rounded-xl bg-[#c8714a]/10 text-[#c8714a] shrink-0">
            <Crown className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-foreground">Você já tem acesso a tudo do Pro</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {isOverdue
                ? 'Pagamento em atraso — regularize para manter o acesso'
                : subscriptionInfo?.next_due_date
                  ? renewalLabel(subscriptionInfo.next_due_date)
                  : 'Assinatura ativa'}
            </p>
            {subscriptionInfo?.first_payment_confirmed_at && (
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Pagamento aprovado em {format(new Date(subscriptionInfo.first_payment_confirmed_at), "dd 'de' MMMM 'de' yyyy", { locale: ptBR })}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Trocar forma de pagamento — só BOLETO <-> CREDIT_CARD por aqui;
          PIX não tem subscription real no Asaas (ver canChangePaymentMethod) */}
      {!showCheckout && canChangePaymentMethod && !showPaymentMethodForm && (
        <div className="rounded-2xl border border-border bg-card p-5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">Forma de pagamento</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Atual: {subscriptionInfo?.billing_type === 'CREDIT_CARD' ? 'Cartão de crédito' : 'Boleto'}
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="shrink-0 gap-1.5"
            onClick={() => {
              setNewBillingType(subscriptionInfo?.billing_type === 'CREDIT_CARD' ? 'BOLETO' : 'CREDIT_CARD')
              setShowPaymentMethodForm(true)
            }}
          >
            <CreditCard className="h-3.5 w-3.5" />
            Trocar forma de pagamento
          </Button>
        </div>
      )}

      {!showCheckout && showPaymentMethodForm && (
        <div className="rounded-2xl border-2 border-[#c8714a] bg-card p-4 sm:p-6 space-y-5">
          <div className="flex items-center justify-between">
            <h3 className="text-[22px] font-normal leading-tight text-foreground" style={{ fontFamily: "var(--font-cormorant), 'Cormorant Garamond', Georgia, serif" }}>
              Trocar forma de pagamento
            </h3>
            <Button variant="ghost" size="icon" aria-label="Fechar" onClick={() => {
              setShowPaymentMethodForm(false)
              setPmCard(EMPTY_CARD); setPmCardErrors({}); setPmCardTried(false)
            }}>
              <X className="h-4 w-4" />
            </Button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {([
              { value: 'BOLETO' as const, label: 'Boleto', icon: QrCode },
              { value: 'CREDIT_CARD' as const, label: 'Cartão de crédito', icon: CreditCard },
            ]).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setNewBillingType(opt.value)}
                className={cn(
                  'p-3 rounded-xl border-2 text-center transition-all flex flex-col items-center gap-1.5',
                  newBillingType === opt.value ? 'border-[#c8714a] bg-[#c8714a]/5' : 'border-border hover:border-[#c8714a]/50'
                )}
              >
                <opt.icon className="h-5 w-5 text-[#c8714a]" />
                <p className="text-xs font-semibold text-foreground">{opt.label}</p>
              </button>
            ))}
          </div>

          {newBillingType === 'CREDIT_CARD' && (
            <section data-pm-card-form aria-label="Dados do cartão" className="rounded-xl border border-border bg-muted/30 p-4 sm:p-5">
              <CardForm value={pmCard} onChange={changePmCard} errors={pmCardErrors} disabled={changingPaymentMethod} />
            </section>
          )}

          <p className="text-xs text-muted-foreground">
            Se já houver uma cobrança gerada para o ciclo atual, ela continua valendo como estava.
            A troca passa a valer a partir do próximo ciclo.
          </p>

          <Button
            className="w-full gap-2 bg-[#A9532F] hover:bg-[#8A4B2C] text-white h-12 text-base sm:text-sm"
            onClick={handleChangePaymentMethod}
            disabled={changingPaymentMethod}
          >
            {changingPaymentMethod ? <Loader2 className="h-4 w-4 animate-spin" /> : <CreditCard className="h-4 w-4" />}
            {changingPaymentMethod ? 'Processando...' : 'Confirmar troca'}
          </Button>
        </div>
      )}

      {/* Planos */}
      {!showCheckout && !isPro && (
        <div>
          <h3 className="text-lg font-semibold text-foreground mb-4">Planos disponíveis</h3>
          {loadingPlans ? (
            <div className="flex items-center gap-2 text-muted-foreground text-sm">
              <Loader2 className="h-4 w-4 animate-spin" />
              Carregando planos...
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 gap-4">
              {dbPlans.map((plan) => {
                const style = PLAN_STYLE[plan.slug] ?? PLAN_STYLE['free']
                const Icon = style.icon
                const isCurrent = currentPlan === plan.slug
                const includedFeatures = plan.features.filter(f => f.included)
                return (
                  <div key={plan.id} className={cn(
                    'relative rounded-2xl border-2 p-6 flex flex-col gap-4 transition-all',
                    style.color,
                    isCurrent ? 'bg-muted/40' : 'bg-card hover:shadow-md'
                  )}>
                    {isCurrent && (
                      <span className="absolute -top-3 left-4 text-[11px] font-bold px-3 py-1 rounded-full bg-foreground text-background">
                        Plano atual
                      </span>
                    )}
                    <div className="flex items-center gap-3">
                      <div className={cn('p-2 rounded-xl', style.badge)}>
                        <Icon className="h-5 w-5" />
                      </div>
                      <div>
                        <p className="font-bold text-foreground">{plan.name}</p>
                        <p className="text-sm text-muted-foreground">
                          <span className="text-xl font-bold text-foreground">{fmtPrice(plan.price)}</span>
                          {' '}{plan.price === 0 ? 'para sempre' : 'por mês'}
                        </p>
                        {plan.annual_note && (
                          <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-0.5">{plan.annual_note}</p>
                        )}
                      </div>
                    </div>

                    <ul className="space-y-2 flex-1">
                      {includedFeatures.map((f) => (
                        <li key={f.text} className="flex items-start gap-2 text-sm text-muted-foreground">
                          <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                          {f.text}
                        </li>
                      ))}
                    </ul>

                    {!isCurrent && plan.slug === 'pro' && (
                      <Button
                        className="w-full gap-2 bg-[#c8714a] hover:bg-[#b5623e] text-white"
                        onClick={() => setShowCheckout(true)}
                      >
                        <ArrowUpCircle className="h-4 w-4" />
                        Assinar agora
                      </Button>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* Cartão aprovado: aguardando a confirmação do Asaas (a comemoração aparece sozinha) */}
      {confirmingCard && !isPro && !confirmingCardSlow && (
        <div role="status" className="flex items-center gap-3 rounded-2xl border border-dashed border-[#c8714a]/60 bg-card px-4 py-3.5 text-sm text-foreground">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#c8714a]" aria-hidden="true" />
          Confirmando o pagamento com o cartão… Em instantes seu plano Pro é ativado.
        </div>
      )}

      {/* Confirmação demorando muito mais que o normal — orienta em vez de girar pra sempre */}
      {confirmingCard && !isPro && confirmingCardSlow && (
        <div role="status" className="flex items-start gap-3 rounded-2xl border border-dashed border-amber-500/60 bg-card px-4 py-3.5 text-sm text-foreground">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500 mt-0.5" aria-hidden="true" />
          <div>
            A confirmação está demorando mais que o normal. Isso pode acontecer se o cartão foi recusado ou houve instabilidade no banco.
            Verifique com seu banco se a cobrança passou ou entre em contato com nosso suporte.
          </div>
        </div>
      )}

      {/* Checkout */}
      {showCheckout && (
        <div className="rounded-2xl border-2 border-[#c8714a] bg-card p-4 sm:p-6 space-y-5 sm:space-y-6">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-[28px] font-normal leading-tight text-foreground" style={{ fontFamily: "var(--font-cormorant), 'Cormorant Garamond', Georgia, serif" }}>
              <Crown className="h-5 w-5 text-[#c8714a]" aria-hidden="true" />
              Assinar o plano <em className="text-[#A9532F] dark:text-[#E39B78]">Pro</em>
            </h3>
            <Button variant="ghost" size="icon" aria-label="Fechar o checkout" onClick={() => {
              setShowCheckout(false)
              setPixData(null)
              setPixUnavailable(false)
              removeCoupon()
              setInstallments(3)
              setCard(EMPTY_CARD); setCardErrors({}); setCardTried(false)
            }}>
              <X className="h-4 w-4" />
            </Button>
          </div>

          {/* PIX automático indisponível (instabilidade da chave Pix na conta
              Asaas) — oferece as duas saídas em vez de só trocar sozinho pro
              cartão, pra quem prefere pagar à vista sem usar cartão */}
          {pixUnavailable && !pixData && (
            <div className="flex items-start gap-3 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4">
              <AlertTriangle className="h-5 w-5 text-amber-500 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-amber-700 dark:text-amber-400">PIX automático temporariamente indisponível</p>
                <p className="text-xs text-amber-600 dark:text-amber-300 mt-0.5">
                  Pague com cartão de crédito (abaixo) ou escolha &quot;Pix direto&quot; para transferir
                  direto para a chave Pix e liberarmos manualmente.
                </p>
              </div>
            </div>
          )}

          {/* QR Code PIX — exibido após criação da assinatura PIX */}
          {pixData ? (
            <PixPayment pix={pixData} onPaid={handlePixPaid} />
          ) : (
          <>

          {/* Ciclo de cobrança */}
          <div className="space-y-2">
            <Label className="text-sm font-medium">Ciclo de cobrança</Label>
            <div className="grid grid-cols-2 gap-3">
              {[
                { value: 'MONTHLY' as const, label: 'Mensal', price: monthlyPrice,  note: '',  sub: '/mês' },
                { value: 'YEARLY'  as const, label: 'Anual',  price: annualPrice1x, note: proPlan?.annual_note ?? '2 meses grátis no pagamento à vista', sub: '/ano à vista' },
              ].map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => { setCycle(opt.value); setCouponResult(null) }}
                  className={cn(
                    'relative p-4 rounded-xl border-2 text-left transition-all',
                    cycle === opt.value ? 'border-[#c8714a] bg-[#c8714a]/5' : 'border-border hover:border-[#c8714a]/50'
                  )}
                >
                  {opt.note && (
                    <span className="absolute -top-2.5 right-3 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500 text-white">
                      {opt.note}
                    </span>
                  )}
                  <p className="font-semibold text-foreground">{opt.label}</p>
                  <p className="text-sm text-muted-foreground">{fmtPrice(opt.price)}{opt.sub}</p>
                  {opt.value === 'YEARLY' && (
                    <p className="text-[10px] text-muted-foreground mt-0.5">ou {fmtPrice(annualPriceFull)} parcelado</p>
                  )}
                </button>
              ))}
            </div>
          </div>

          {/* Forma de pagamento */}
          <div className="space-y-2">
            <Label className="text-sm font-medium">Forma de pagamento</Label>
            <div className="grid grid-cols-2 gap-3">
              {BILLING_OPTIONS.map((opt) => {
                const Icon = opt.icon
                const desc = opt.value === 'PIX'
                  ? 'À vista · aprovação imediata'
                  : cycle === 'YEARLY'
                    ? `até 6x · 3x sem juros`
                    : `À vista · ${fmtPrice(finalPrice)}`
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => { setBillingType(opt.value); setPixUnavailable(false) }}
                    className={cn(
                      'p-3 rounded-xl border-2 text-center transition-all flex flex-col items-center gap-1.5',
                      billingType === opt.value ? 'border-[#c8714a] bg-[#c8714a]/5' : 'border-border hover:border-[#c8714a]/50'
                    )}
                  >
                    <Icon className="h-5 w-5 text-[#c8714a]" />
                    <p className="text-xs font-semibold text-foreground">{opt.label}</p>
                    <p className="text-[10px] text-muted-foreground">{desc}</p>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Seletor de parcelas (anual + cartão) */}
          {billingType === 'CREDIT_CARD' && cycle === 'YEARLY' && (
            <div className="space-y-2">
              <Label className="text-sm font-medium">Parcelamento</Label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {[1, 2, 3, 4, 5, 6].map((n) => {
                  const semJuros  = n <= 3
                  // 1x usa preço com desconto; 2x+ usa preço cheio
                  const baseForN  = n === 1 ? annualPrice1x : annualPriceFull
                  const parcVal   = Math.ceil((baseForN / n) * 100) / 100
                  return (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setInstallments(n)}
                      className={cn(
                        'p-2 sm:p-2.5 rounded-xl border-2 text-center transition-all flex flex-col items-center gap-0.5',
                        installments === n ? 'border-[#c8714a] bg-[#c8714a]/5' : 'border-border hover:border-[#c8714a]/50'
                      )}
                    >
                      <p className="text-[11px] sm:text-xs font-bold text-foreground leading-tight">{n}x {fmtPrice(parcVal)}</p>
                      <p className={cn('text-[10px] font-medium', semJuros ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400')}>
                        {semJuros ? 'sem juros' : 'c/ juros*'}
                      </p>
                    </button>
                  )
                })}
              </div>
              {installments > 3 && (
                <p className="text-[11px] text-muted-foreground">* Juros calculados pelo Asaas no momento do pagamento.</p>
              )}
            </div>
          )}

          {/* Formulário de cartão */}
          {billingType === 'CREDIT_CARD' && (
            <section data-card-form aria-label="Dados do cartão" className="rounded-xl border border-border bg-muted/30 p-4 sm:p-5">
              <CardForm value={card} onChange={changeCard} errors={cardErrors} disabled={submitting} />
            </section>
          )}

          {/* Pix manual — transferência direta + comprovante por WhatsApp,
              liberação em até 24h pelo Eduardo. Não chama /api/checkout/asaas:
              não há nada pra criar no Asaas, é dinheiro recebido fora do gateway. */}
          {billingType === 'PIX_MANUAL' && (
            <section aria-label="Pix direto" className="rounded-xl border border-border bg-muted/30 p-4 sm:p-5 space-y-3">
              <p className="text-sm text-muted-foreground">
                Transfira o valor abaixo para a chave Pix e envie o comprovante
                pelo WhatsApp — a liberação do plano Pro é feita manualmente,
                em até 24h.
              </p>
              <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background p-3">
                <div className="min-w-0">
                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Chave Pix (CNPJ)</p>
                  <p className="text-sm font-semibold text-foreground truncate">{MANUAL_PIX_CNPJ_FORMATTED}</p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0 gap-1.5"
                  onClick={() => {
                    navigator.clipboard.writeText(MANUAL_PIX_CNPJ)
                    toast.success('Chave Pix copiada!')
                  }}
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copiar
                </Button>
              </div>
              <div className="rounded-lg border border-border bg-background p-3">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Valor a transferir</p>
                <p className="text-lg font-bold text-foreground">{fmtPrice(finalPrice)}{cycle === 'MONTHLY' ? '/mês' : '/ano'}</p>
              </div>
              <Button
                type="button"
                className="w-full gap-2 bg-[#25D366] hover:bg-[#1DA851] text-white"
                disabled={!supportWhatsapp?.phone}
                onClick={() => {
                  if (!supportWhatsapp?.phone) return
                  const orgName = me?.organizationName ?? 'meu ateliê'
                  const cycleLabel = cycle === 'MONTHLY' ? 'mensal' : 'anual'
                  const text = `Olá! Fiz a transferência Pix de ${fmtPrice(finalPrice)} referente à assinatura ${cycleLabel} do plano Pro para "${orgName}". Segue o comprovante.`
                  // sanitiza pra dígitos — wa.me quebra com formatação
                  // (espaços, +, parênteses) caso o número seja salvo assim
                  const digitsOnly = supportWhatsapp.phone.replace(/\D/g, '')
                  window.open(`https://wa.me/${digitsOnly}?text=${encodeURIComponent(text)}`, '_blank')
                }}
              >
                <MessageCircle className="h-4 w-4" />
                {supportWhatsapp?.phone
                  ? 'Já paguei, enviar comprovante'
                  : loadingWhatsapp
                    ? 'Carregando...'
                    : 'WhatsApp de suporte não configurado'}
              </Button>
            </section>
          )}

          {/* Cupom de desconto */}
          <div className="space-y-2">
            <Label className="text-sm font-medium flex items-center gap-1.5">
              <Tag className="h-3.5 w-3.5" />
              Cupom de desconto (opcional)
            </Label>
            {couponResult?.valid ? (
              <div className="flex items-center gap-3 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950 border border-emerald-200 dark:border-emerald-800">
                <Check className="h-5 w-5 text-emerald-600 shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">{couponResult.code}</p>
                  <p className="text-xs text-emerald-600 dark:text-emerald-500">
                    {couponResult.description ?? (
                      (couponResult.bonus_cycles ?? 0) > 0 && (couponResult.discount_amount ?? 0) === 0
                        ? `+${couponResult.bonus_cycles} ${couponResult.bonus_cycles === 1 ? 'mês extra' : 'meses extras'} de acesso`
                        : `Desconto de ${fmtPrice(couponResult.discount_amount ?? 0)}`
                    )}
                  </p>
                  <p className="text-[10px] text-muted-foreground mt-0.5">
                    {(couponResult.bonus_cycles ?? 0) > 0
                      ? 'Próxima cobrança adiada — valor continua o mesmo'
                      : 'Aplicado apenas na 1ª cobrança'}
                  </p>
                </div>
                <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0 text-emerald-600" onClick={removeCoupon}>
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
            ) : (
              <div className="flex gap-2">
                <Input
                  placeholder="CUPOM10"
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                  onKeyDown={(e) => e.key === 'Enter' && validateCoupon()}
                  className="uppercase"
                />
                <Button
                  variant="outline"
                  onClick={() => validateCoupon()}
                  disabled={validatingCoupon || !couponCode.trim()}
                  className="shrink-0"
                >
                  {validatingCoupon ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Aplicar'}
                </Button>
              </div>
            )}
          </div>

          {/* Resumo do pedido + botão de submit — Pix manual não passa pelo
              Asaas, o pagamento acontece fora do sistema e a liberação é
              manual, então não há nada a "assinar" aqui */}
          {billingType !== 'PIX_MANUAL' && (
            <>
              <div className="rounded-xl bg-muted/40 p-4 space-y-2 text-sm">
                <div className="flex justify-between text-muted-foreground">
                  <span>Plano Pro {cycle === 'MONTHLY' ? 'Mensal' : 'Anual'}</span>
                  <span>{fmtPrice(basePrice)}</span>
                </div>
                {couponResult?.valid && (couponResult.discount_amount ?? 0) > 0 && (
                  <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                    <span>Desconto ({couponResult.code})</span>
                    <span>− {fmtPrice(couponResult.discount_amount ?? 0)}</span>
                  </div>
                )}
                {couponResult?.valid && (couponResult.bonus_cycles ?? 0) > 0 && (couponResult.discount_amount ?? 0) === 0 && (
                  <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                    <span>Bônus ({couponResult.code})</span>
                    <span>+{couponResult.bonus_cycles} {couponResult.bonus_cycles === 1 ? 'mês' : 'meses'}</span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-foreground pt-2 border-t border-border">
                  <span>Total</span>
                  <span>
                    {activeInstallments > 1
                      ? `${activeInstallments}x de ${fmtPrice(installmentValue)}${activeInstallments > 3 ? ' + juros' : ''}`
                      : `${fmtPrice(finalPrice)}${cycle === 'MONTHLY' ? '/mês' : '/ano'}`}
                  </span>
                </div>
              </div>

              <Button
                className="w-full gap-2 bg-[#A9532F] hover:bg-[#8A4B2C] text-white h-12 text-base sm:text-sm"
                onClick={handleCheckout}
                disabled={submitting}
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CreditCard className="h-4 w-4" />
                )}
                {submitting
                  ? 'Processando...'
                  : activeInstallments > 1
                    ? `Assinar — ${activeInstallments}x de ${fmtPrice(installmentValue)}${activeInstallments > 3 ? ' + juros' : ''}`
                    : `Assinar por ${fmtPrice(finalPrice)}${cycle === 'MONTHLY' ? '/mês' : '/ano'}`}
              </Button>

              <p className="text-xs text-center text-muted-foreground">
                Pagamento processado com segurança pelo Asaas. Cancele quando quiser.
              </p>
            </>
          )}

          </>
          )} {/* fim pixData ? ... : <> ... </> */}
        </div>
      )}

      {/* Informações de pagamento */}
      {!showCheckout && (
        <div className="rounded-2xl border border-border bg-card p-6 space-y-4">
          <h3 className="text-lg font-semibold text-foreground">Pagamento e cobrança</h3>
          <div className="grid sm:grid-cols-3 gap-4">
            {[
              { icon: CreditCard, title: 'Formas aceitas', desc: 'PIX e Cartão de Crédito' },
              { icon: Calendar,   title: 'Ciclo de cobrança', desc: 'Mensal ou Anual — cancele quando quiser' },
              { icon: Shield,     title: 'Segurança', desc: 'Pagamentos processados pelo Asaas' },
            ].map(({ icon: Icon, title, desc }) => (
              <div key={title} className="flex items-start gap-3 p-4 rounded-xl bg-muted/40">
                <Icon className="h-5 w-5 text-[#c8714a] shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-foreground">{title}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">{desc}</p>
                </div>
              </div>
            ))}
          </div>
          <div className="flex items-center gap-2 pt-2 border-t border-border">
            <p className="text-xs text-muted-foreground flex-1">
              Dúvidas sobre pagamento? Entre em contato com nosso suporte.
            </p>
            <Button variant="outline" size="sm" className="gap-2 shrink-0" asChild>
              <a href="mailto:suporte@meuateliersistema.com.br">
                <ExternalLink className="h-3.5 w-3.5" />
                Contato
              </a>
            </Button>
          </div>

          {/* Toggle: lançar assinatura no financeiro */}
          {isPro && (
            <div className="flex items-center justify-between gap-4 pt-2 border-t border-border">
              <div>
                <p className="text-sm font-medium text-foreground">Lançar pagamentos no financeiro</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Ao confirmar cada cobrança, cria automaticamente um lançamento em Contas a Pagar já pago.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoLaunch}
                disabled={savingAutoLaunch}
                onClick={() => saveAutoLaunch(!autoLaunch)}
                className={cn(
                  'relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200',
                  autoLaunch ? 'bg-[#c8714a]' : 'bg-muted',
                  savingAutoLaunch && 'opacity-50 cursor-not-allowed'
                )}
              >
                <span className={cn(
                  'pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200',
                  autoLaunch ? 'translate-x-5' : 'translate-x-0'
                )} />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
