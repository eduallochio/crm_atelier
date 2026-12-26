const BASE_URL = process.env.ASAAS_BASE_URL ?? 'https://api.asaas.com/v3'
const API_KEY  = process.env.ASAAS_API_KEY ?? ''

async function asaasFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'access_token': API_KEY,
      ...(options.headers ?? {}),
    },
  })

  if (!res.ok) {
    const body = await res.text()
    throw new Error(`Asaas ${options.method ?? 'GET'} ${path} → ${res.status}: ${body}`)
  }

  return res.json() as Promise<T>
}

// ─── Tipos ────────────────────────────────────────────────────────────────────

export interface AsaasCustomer {
  id: string
  name: string
  email: string
  cpfCnpj: string
  phone?: string
  mobilePhone?: string
}

export interface AsaasSubscription {
  id: string
  customer: string
  billingType: 'BOLETO' | 'CREDIT_CARD' | 'PIX'
  value: number
  nextDueDate: string
  cycle: 'MONTHLY' | 'YEARLY'
  description: string
  status: string
  discount?: { value: number; type: 'FIXED' | 'PERCENTAGE' }
}

export interface AsaasPayment {
  id: string
  customer: string
  subscription?: string
  externalReference?: string
  billingType: string
  value: number
  netValue: number
  status: 'PENDING' | 'RECEIVED' | 'CONFIRMED' | 'OVERDUE' | 'REFUNDED' | 'RECEIVED_IN_CASH' | 'REFUND_REQUESTED' | 'CHARGEBACK_REQUESTED' | 'CHARGEBACK_DISPUTE' | 'AWAITING_CHARGEBACK_REVERSAL' | 'DUNNING_REQUESTED' | 'DUNNING_RECEIVED' | 'AWAITING_RISK_ANALYSIS'
  dueDate: string
  paymentDate?: string
  confirmedDate?: string
  invoiceUrl?: string
  bankSlipUrl?: string
  pixQrCodeId?: string
}

// ─── Customers ────────────────────────────────────────────────────────────────

export async function createCustomer(data: {
  name: string
  email: string
  cpfCnpj?: string
  phone?: string
  mobilePhone?: string
}): Promise<AsaasCustomer> {
  return asaasFetch<AsaasCustomer>('/customers', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function findCustomerByCpfCnpj(cpfCnpj: string): Promise<AsaasCustomer | null> {
  const clean = cpfCnpj.replace(/\D/g, '')
  const res = await asaasFetch<{ data: AsaasCustomer[] }>(`/customers?cpfCnpj=${clean}`)
  return res.data[0] ?? null
}

// ─── Subscriptions ────────────────────────────────────────────────────────────

export interface AsaasCreditCard {
  holderName: string
  number: string
  expiryMonth: string
  expiryYear: string
  ccv: string
}

export interface AsaasCreditCardHolderInfo {
  name: string
  email: string
  cpfCnpj: string
  postalCode?: string
  addressNumber?: string
  phone?: string
  mobilePhone?: string
  // addressNumber é obrigatório pelo Asaas para assinaturas com cartão
}

export async function createSubscription(data: {
  customer: string
  billingType: 'BOLETO' | 'CREDIT_CARD' | 'PIX'
  value: number
  nextDueDate: string // YYYY-MM-DD
  cycle: 'MONTHLY' | 'YEARLY'
  description: string
  discount?: { value: number; type: 'FIXED' | 'PERCENTAGE' }
  externalReference?: string
  creditCard?: AsaasCreditCard
  creditCardHolderInfo?: AsaasCreditCardHolderInfo
  remoteIp?: string
  installmentCount?: number
  installmentValue?: number
  callback?: { successUrl: string; autoRedirect?: boolean }
}): Promise<AsaasSubscription> {
  return asaasFetch<AsaasSubscription>('/subscriptions', {
    method: 'POST',
    body: JSON.stringify({
      ...data,
      // Desliga todos os emails do Asaas — usamos Resend para notificações
      notifications: {
        sendPaymentCreatedNotification:   false,
        sendPaymentDueNotification:       false,
        sendPaymentConfirmedNotification: false,
        sendPaymentOverdueNotification:   false,
        sendPaymentReceivedNotification:  false,
      },
    }),
  })
}

export async function getSubscription(id: string): Promise<AsaasSubscription> {
  return asaasFetch<AsaasSubscription>(`/subscriptions/${id}`)
}

export async function cancelSubscription(id: string): Promise<void> {
  await asaasFetch(`/subscriptions/${id}`, { method: 'DELETE' })
}

export async function updateSubscription(id: string, data: {
  value?: number
  cycle?: 'MONTHLY' | 'YEARLY'
  nextDueDate?: string
  discount?: { value: number; type: 'FIXED' | 'PERCENTAGE' }
}): Promise<AsaasSubscription> {
  return asaasFetch<AsaasSubscription>(`/subscriptions/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

// ─── Payments ─────────────────────────────────────────────────────────────────

// Cobrança avulsa (fora de subscription) — necessária para PIX em
// assinaturas: o Asaas rejeita billingType PIX em /subscriptions (só aceita
// em /payments, ou via Pix Automático, recurso separado não habilitado).
// Cada ciclo de uma assinatura PIX é uma chamada nova a esta função, feita
// pelo checkout (1ª cobrança) ou pelo cron de renovação (ciclos seguintes).
export async function createPayment(data: {
  customer: string
  billingType: 'PIX' | 'CREDIT_CARD' | 'BOLETO'
  value: number
  dueDate: string // YYYY-MM-DD
  description: string
  discount?: { value: number; type: 'FIXED' | 'PERCENTAGE' }
  externalReference?: string
}): Promise<AsaasPayment> {
  return asaasFetch<AsaasPayment>('/payments', {
    method: 'POST',
    body: JSON.stringify({
      ...data,
      // Desliga todos os emails do Asaas — usamos Resend para notificações
      notifications: {
        sendPaymentCreatedNotification:   false,
        sendPaymentDueNotification:       false,
        sendPaymentConfirmedNotification: false,
        sendPaymentOverdueNotification:   false,
        sendPaymentReceivedNotification:  false,
      },
    }),
  })
}

export async function getPayment(id: string): Promise<AsaasPayment> {
  return asaasFetch<AsaasPayment>(`/payments/${id}`)
}

export async function getSubscriptionPayments(subscriptionId: string): Promise<AsaasPayment[]> {
  const res = await asaasFetch<{ data: AsaasPayment[] }>(`/payments?subscription=${subscriptionId}`)
  return res.data
}

export async function getCustomerPayments(customerId: string): Promise<AsaasPayment[]> {
  const res = await asaasFetch<{ data: AsaasPayment[] }>(`/payments?customer=${customerId}`)
  return res.data
}

export async function deletePayment(id: string): Promise<void> {
  await asaasFetch(`/payments/${id}`, { method: 'DELETE' })
}

// Dá baixa manual numa cobrança (Pix direto/dinheiro recebido fora do
// gateway) — dispara o webhook PAYMENT_RECEIVED com billingType
// RECEIVED_IN_CASH, que app/api/webhooks/asaas/route.ts já processa
// sozinho (ativa o plano, avança o ciclo, aplica bônus se for o caso).
// Ver app/api/admin/organizations/[id]/payments/[paymentId]/receive/route.ts
export async function receivePaymentInCash(id: string, data: {
  paymentDate: string
  value: number
  notifyCustomer?: boolean
}): Promise<AsaasPayment> {
  return asaasFetch<AsaasPayment>(`/payments/${id}/receiveInCash`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

// ─── PIX QR Code ──────────────────────────────────────────────────────────────

export async function getPixQrCode(paymentId: string): Promise<{ encodedImage: string; payload: string; expirationDate: string }> {
  return asaasFetch(`/payments/${paymentId}/pixQrCode`)
}
