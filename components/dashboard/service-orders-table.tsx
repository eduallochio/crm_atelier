'use client'

import { useEffect, useState } from 'react'
import { Trash2, Eye, User, Calendar, MessageCircle, AlertCircle, Clock, Square, CheckSquare, Printer, Banknote, CheckCircle2, ReceiptText, Send, Landmark, CircleDashed } from 'lucide-react'
import type { ServiceOrder } from '@/lib/validations/service-order'
import { useDeleteServiceOrder, useUpdateServiceOrder } from '@/hooks/use-service-orders'
import { useActivePaymentMethods } from '@/hooks/use-payment-methods'
import { Button } from '@/components/ui/button'
import { generateThermalPDF, generateWhatsAppText, loadLogoAsDataUrl } from '@/lib/utils/thermal-printer'
import { useOrganizationSettings, useSystemPreferences, useOrderSettings } from '@/hooks/use-settings'
import { toast } from 'sonner'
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

interface ServiceOrdersTableProps {
  orders: ServiceOrder[]
  onView: (order: ServiceOrder) => void
  onBulkAction?: (action: string, orderIds: string[]) => void
}

const statusColors = {
  pendente: 'bg-yellow-100 dark:bg-yellow-950/50 text-yellow-800 dark:text-yellow-400',
  em_andamento: 'bg-blue-100 dark:bg-blue-950/50 text-blue-800 dark:text-blue-400',
  concluido: 'bg-green-100 dark:bg-green-950/50 text-green-800 dark:text-green-400',
  cancelado: 'bg-red-100 dark:bg-red-950/50 text-red-800 dark:text-red-400',
}

const statusLabels = {
  pendente: 'Pendente',
  em_andamento: 'Em Andamento',
  concluido: 'Concluído',
  cancelado: 'Cancelado',
}

export function ServiceOrdersTable({ orders, onView, onBulkAction }: ServiceOrdersTableProps) {
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [bulkDeletePending, setBulkDeletePending] = useState(false)
  const [selectedOrders, setSelectedOrders] = useState<Set<string>>(new Set())
  const [pendingConcluir, setPendingConcluir] = useState<{ id: string; saldo: number } | null>(null)
  // Guarda o id (nunca nulo/vazio por edição) do método, não o code — code
  // é um campo opcional que fica null após qualquer edição do método (ver
  // comentário em app/api/payment-methods/[id]/route.ts), o que travava a
  // seleção com value="" para métodos já editados nesta mesma tabela.
  const [selectedPaymentMethodId, setSelectedPaymentMethodId] = useState<string>('')
  const [paymentDate, setPaymentDate] = useState<string>(() => new Date().toISOString().split('T')[0])
  const [registeringCashier, setRegisteringCashier] = useState<string | null>(null)
  const deleteOrder = useDeleteServiceOrder()
  const updateOrder = useUpdateServiceOrder()
  const { data: paymentMethods = [] } = useActivePaymentMethods()
  // forma_pagamento salva na OS pode ser o code ou, em ordens antigas, o
  // próprio name — tenta achar por code primeiro e cai para name.
  const resolvePaymentMethodId = (formaPagamento: string | null | undefined) =>
    paymentMethods.find((m) => m.code === formaPagamento || m.name === formaPagamento)?.id || ''
  const { data: orgSettings } = useOrganizationSettings()
  const { data: systemPrefs } = useSystemPreferences()
  const { data: orderSettings } = useOrderSettings()
  const destacarEmbalagem = !!systemPrefs?.embalagem_destacar_recibo
  const showLogo = !!orderSettings?.show_logo_on_print
  const mostrarHorarioRetirada = !!orderSettings?.usa_horario_retirada

  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!showLogo || !orgSettings?.logo_url) { setLogoDataUrl(null); return }
    let cancelled = false
    loadLogoAsDataUrl(orgSettings.logo_url).then(url => { if (!cancelled) setLogoDataUrl(url) })
    return () => { cancelled = true }
  }, [showLogo, orgSettings?.logo_url])

  const orgData = orgSettings ? {
    name: orgSettings.name,
    instagram: orgSettings.instagram,
    facebook: orgSettings.facebook,
    twitter: orgSettings.twitter,
    tiktok: orgSettings.tiktok,
    kwai: orgSettings.kwai,
    logo_data_url: showLogo ? logoDataUrl : null,
  } : undefined

  const handleDelete = async () => {
    if (deleteId) {
      await deleteOrder.mutateAsync(deleteId)
      setDeleteId(null)
    }
  }

  const parseLocalDate = (dateStr: string | null | undefined): Date => {
    if (!dateStr) return new Date()
    const [y, m, d] = dateStr.split('T')[0].split('-').map(Number)
    return new Date(y, m - 1, d)
  }

  const fmtDate = (dateStr: string | null | undefined) => {
    if (!dateStr) return '—'
    const [y, m, d] = dateStr.split('T')[0].split('-')
    return `${d}/${m}/${y}`
  }

  // Verificar se ordem está atrasada
  const isOverdue = (order: ServiceOrder) => {
    if (order.status === 'concluido' || order.status === 'cancelado') return false
    if (!order.data_prevista) return false
    const today = new Date(); today.setHours(0, 0, 0, 0)
    return parseLocalDate(order.data_prevista) < today
  }

  // Calcular dias restantes/atrasados
  const getDaysRemaining = (order: ServiceOrder) => {
    if (!order.data_prevista) return null
    const today = new Date(); today.setHours(0, 0, 0, 0)
    return Math.ceil((parseLocalDate(order.data_prevista).getTime() - today.getTime()) / (1000 * 60 * 60 * 24))
  }

  const handleSendOS = (order: ServiceOrder) => {
    if (!order.client?.telefone) {
      toast.error('Cliente não possui telefone cadastrado')
      return
    }
    const telefone = order.client.telefone.replace(/\D/g, '')
    const telefoneFormatado = telefone.startsWith('55') ? telefone : `55${telefone}`
    const msg = generateWhatsAppText(order, orgSettings?.name || 'Meu Atelier', orgData, destacarEmbalagem, mostrarHorarioRetirada)
    window.open(`https://wa.me/${telefoneFormatado}?text=${encodeURIComponent(msg)}`, '_blank')
  }

  const handleWhatsAppClick = (order: ServiceOrder) => {
    if (!order.client?.telefone) {
      toast.error('Cliente não possui telefone cadastrado')
      return
    }

    // Remover caracteres especiais do telefone
    const telefone = order.client.telefone.replace(/\D/g, '')
    
    // Verificar se tem código do país, senão adicionar +55 (Brasil)
    const telefoneFormatado = telefone.startsWith('55') ? telefone : `55${telefone}`
    
    // Criar mensagem
    const numeroOrdem = order.numero.toString().padStart(6, '0')
    const nomeCliente = order.client.nome
    const mensagem = encodeURIComponent(
      `Olá ${nomeCliente}!\n\n` +
      `Temos uma ótima notícia!\n\n` +
      `Sua ordem de serviço *#${numeroOrdem}* foi concluída e está pronta para retirada!\n\n` +
      `Aguardamos seu contato para combinar a entrega.\n\n` +
      `Qualquer dúvida, estamos à disposição!`
    )
    
    // Abrir WhatsApp Web
    window.open(`https://wa.me/${telefoneFormatado}?text=${mensagem}`, '_blank')
  }



  const handleStatusChange = async (orderId: string, newStatus: ServiceOrder['status']) => {
    if (newStatus === 'concluido') {
      const order = orders.find(o => o.id === orderId)
      if (order) {
        const saldo = Number(order.valor_total || 0) - Number(order.valor_pago || 0)
        if (saldo > 0) {
          setSelectedPaymentMethodId(resolvePaymentMethodId(order.forma_pagamento))
          setPaymentDate(new Date().toISOString().split('T')[0])
          setPendingConcluir({ id: orderId, saldo })
          return
        }
      }
    }
    await updateOrder.mutateAsync({ id: orderId, input: { status: newStatus } })
  }

  const confirmConcluirPago = async () => {
    if (!pendingConcluir) return
    const selectedMethod = paymentMethods.find((m) => m.id === selectedPaymentMethodId)
    if (!selectedMethod) {
      toast.error('Selecione a forma de pagamento')
      return
    }
    try {
      // Salva sempre o name (nunca o code): code é um campo técnico opcional
      // que pode estar vazio, e outras partes do sistema (recibo térmico,
      // preview de OS) comparam forma_pagamento por texto — um valor
      // instável quebraria essas checagens.
      const result = await updateOrder.mutateAsync({
        id: pendingConcluir.id,
        input: { status: 'concluido', payment_action: 'paid', forma_pagamento: selectedMethod.name, payment_date: paymentDate },
      })
      if (result.no_cashier_session) {
        const isPix = selectedMethod.name.toLowerCase().includes('pix')
        if (isPix) {
          toast.warning(
            'OS concluída como paga, mas o valor não foi lançado no caixa pois não há nenhum caixa aberto. ' +
            'Para registrar recebimentos via PIX, cadastre um caixa com a chave PIX correspondente (ex: "Nubank PIX", "Conta PIX") ' +
            'em Financeiro → Caixa, e abra uma sessão antes de finalizar as ordens.',
            { duration: 10000 }
          )
        } else {
          toast.success('OS concluída e registrada como paga!')
        }
      }
    } finally {
      setPendingConcluir(null)
    }
  }

  const confirmConcluirReceivable = async () => {
    if (!pendingConcluir) return
    try {
      await updateOrder.mutateAsync({
        id: pendingConcluir.id,
        input: { status: 'concluido', payment_action: 'receivable' },
      })
    } finally {
      setPendingConcluir(null)
    }
  }

  const confirmConcluirUndecided = async () => {
    if (!pendingConcluir) return
    try {
      await updateOrder.mutateAsync({
        id: pendingConcluir.id,
        input: { status: 'concluido', payment_action: 'undecided' },
      })
      toast.success('OS concluída. O pagamento pode ser registrado depois.')
    } finally {
      setPendingConcluir(null)
    }
  }

  const handleRegisterInCashier = async (orderId: string) => {
    setRegisteringCashier(orderId)
    try {
      const res = await fetch(`/api/orders/${orderId}/register-cashier`, { method: 'POST' })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error || 'Erro ao lançar no caixa')
        return
      }
      toast.success('OS lançada no caixa com sucesso!')
    } catch {
      toast.error('Erro ao lançar no caixa')
    } finally {
      setRegisteringCashier(null)
    }
  }

  // Bulk actions
  const toggleSelectOrder = (orderId: string) => {
    const newSelected = new Set(selectedOrders)
    if (newSelected.has(orderId)) {
      newSelected.delete(orderId)
    } else {
      newSelected.add(orderId)
    }
    setSelectedOrders(newSelected)
  }

  const toggleSelectAll = () => {
    if (selectedOrders.size === orders.length) {
      setSelectedOrders(new Set())
    } else {
      setSelectedOrders(new Set(orders.map(o => o.id)))
    }
  }

  const handleBulkDelete = () => {
    if (selectedOrders.size === 0) return
    setBulkDeletePending(true)
  }

  const confirmBulkDelete = async () => {
    for (const orderId of selectedOrders) {
      await deleteOrder.mutateAsync(orderId)
    }
    setSelectedOrders(new Set())
    setBulkDeletePending(false)
  }

  const handleBulkStatusChange = async (newStatus: ServiceOrder['status']) => {
    if (selectedOrders.size === 0) return
    
    for (const orderId of selectedOrders) {
      await updateOrder.mutateAsync({
        id: orderId,
        input: { status: newStatus }
      })
    }
    setSelectedOrders(new Set())
  }

  if (orders.length === 0) {
    return (
      <div className="text-center py-12 bg-card rounded-lg border border-border">
        <p className="text-muted-foreground mb-2">Nenhuma ordem de serviço cadastrada</p>
        <p className="text-sm text-muted-foreground/70">
          Comece criando sua primeira ordem
        </p>
      </div>
    )
  }

  return (
    <>
      {/* Bulk Actions Bar */}
      {selectedOrders.size > 0 && (
        <div className="bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 rounded-lg p-4 mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckSquare className="h-5 w-5 text-blue-600 dark:text-blue-400" />
            <span className="font-medium text-blue-900 dark:text-blue-300">
              {selectedOrders.size} {selectedOrders.size === 1 ? 'ordem selecionada' : 'ordens selecionadas'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <select
              onChange={(e) => {
                if (e.target.value) {
                  handleBulkStatusChange(e.target.value as ServiceOrder['status'])
                  e.target.value = ''
                }
              }}
              className="text-sm rounded-md border border-blue-300 dark:border-blue-700 bg-background text-foreground px-3 py-1.5"
            >
              <option value="">Mudar status...</option>
              <option value="pendente">Pendente</option>
              <option value="em_andamento">Em Andamento</option>
              <option value="concluido">Concluído</option>
              <option value="cancelado">Cancelado</option>
            </select>
            <Button
              variant="outline"
              size="sm"
              onClick={handleBulkDelete}
              className="text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/50"
            >
              <Trash2 className="h-4 w-4 mr-1" />
              Excluir
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSelectedOrders(new Set())}
            >
              Cancelar
            </Button>
          </div>
        </div>
      )}

      {/* Mobile: card list */}
      <div className="sm:hidden space-y-3">
        {orders.map((order) => {
          const overdue = isOverdue(order)
          const daysRemaining = getDaysRemaining(order)
          return (
            <div
              key={order.id}
              className={`relative bg-card border rounded-2xl overflow-hidden p-4 hover:shadow-lg hover:-translate-y-1 transition-all duration-300 ${overdue ? 'border-red-300 dark:border-red-800' : 'border-border/40'}`}
            >
              <div className={`absolute inset-0 opacity-[0.05] dark:opacity-[0.10] pointer-events-none ${overdue ? 'bg-red-500' : 'bg-green-500'}`} />
              <div className={`absolute -bottom-6 -right-6 w-20 h-20 rounded-full opacity-15 blur-2xl pointer-events-none ${overdue ? 'bg-red-500' : 'bg-green-500'}`} />
              {/* Header */}
              <div className="flex items-start justify-between gap-2 mb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-bold text-foreground">
                    #{order.numero.toString().padStart(6, '0')}
                  </span>
                  <select
                    value={order.status}
                    onChange={(e) => handleStatusChange(order.id, e.target.value as ServiceOrder['status'])}
                    className={`text-xs font-medium px-2 py-0.5 rounded-full border-0 cursor-pointer ${statusColors[order.status]}`}
                    disabled={updateOrder.isPending}
                  >
                    <option value="pendente">Pendente</option>
                    <option value="em_andamento">Em Andamento</option>
                    <option value="concluido">Concluído</option>
                    <option value="cancelado">Cancelado</option>
                  </select>
                  {overdue && (
                    <span className="flex items-center gap-1 text-xs font-semibold text-red-600 dark:text-red-400 bg-red-100 dark:bg-red-950/50 px-2 py-0.5 rounded-full">
                      <AlertCircle className="h-3 w-3" />
                      ATRASADA
                    </span>
                  )}
                  {!overdue && daysRemaining !== null && daysRemaining >= 0 && daysRemaining <= 3 && order.status !== 'concluido' && order.status !== 'cancelado' && (
                    <span className="flex items-center gap-1 text-xs font-medium text-orange-600 dark:text-orange-400 bg-orange-100 dark:bg-orange-950/50 px-2 py-0.5 rounded-full">
                      <Clock className="h-3 w-3" />
                      {daysRemaining === 0 ? 'Hoje' : `${daysRemaining}d`}
                    </span>
                  )}
                </div>
                <button
                  onClick={() => toggleSelectOrder(order.id)}
                  className="text-muted-foreground hover:text-foreground shrink-0"
                >
                  {selectedOrders.has(order.id) ? <CheckSquare className="h-5 w-5 text-blue-600" /> : <Square className="h-5 w-5" />}
                </button>
              </div>

              {/* Cliente */}
              <div className="flex items-center gap-2 mb-2">
                <User className="h-4 w-4 text-muted-foreground shrink-0" />
                <div className="min-w-0">
                  <p className="font-medium text-foreground truncate">{order.client?.nome || 'Cliente não informado'}</p>
                  {order.client?.telefone && (
                    <p className="text-xs text-muted-foreground">{order.client.telefone}</p>
                  )}
                </div>
              </div>

              {/* Datas + valor */}
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="text-xs text-muted-foreground space-y-0.5">
                  <div className="flex items-center gap-1">
                    <Calendar className="h-3 w-3" />
                    {fmtDate(order.data_abertura)}
                    {order.data_prevista && <span className="text-muted-foreground/60">→ {fmtDate(order.data_prevista)}</span>}
                  </div>
                  {order.data_conclusao && (
                    <div className="text-green-600 dark:text-green-400">Concluído: {fmtDate(order.data_conclusao)}</div>
                  )}
                </div>
                <div className="text-right shrink-0">
                  <div className="flex items-center text-base font-semibold text-green-600 dark:text-green-400">
                    R$ {Number(order.valor_total).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                  </div>
                  {order.items && order.items.length > 0 && (
                    <div className="text-xs text-muted-foreground">{order.items.length} {order.items.length === 1 ? 'item' : 'itens'}</div>
                  )}
                </div>
              </div>

              {/* Badge pagamento pendente */}
              {order.status === 'concluido' && order.status_pagamento !== 'pago' && (
                <button
                  type="button"
                  title="Clique para registrar pagamento"
                  onClick={() => { setSelectedPaymentMethodId(resolvePaymentMethodId(order.forma_pagamento)); setPaymentDate(new Date().toISOString().split('T')[0]); setPendingConcluir({ id: order.id, saldo: Number(order.valor_total || 0) - Number(order.valor_pago || 0) }) }}
                  className="flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-400 bg-amber-100 dark:bg-amber-950/50 hover:bg-amber-200 dark:hover:bg-amber-900/60 px-2 py-1 rounded-full mb-3 transition-colors"
                >
                  <Banknote className="h-3 w-3" />
                  R$ {(Number(order.valor_total || 0) - Number(order.valor_pago || 0)).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} pendente
                </button>
              )}

              {/* Ações */}
              <div className="flex flex-wrap items-center gap-1 border-t border-border pt-3 mt-1">
                <Button variant="ghost" size="icon" className="h-8 w-8 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50"
                  onClick={() => { try { generateThermalPDF(order, orgSettings?.name, orgData, destacarEmbalagem, mostrarHorarioRetirada); toast.success('PDF gerado!') } catch { toast.error('Erro ao gerar PDF') } }}
                  title="Gerar PDF">
                  <Printer className="h-4 w-4" />
                </Button>
                {order.client?.telefone && (
                  <Button variant="ghost" size="icon" className="h-8 w-8 text-green-600 dark:text-green-400 hover:bg-green-50 dark:hover:bg-green-950/50"
                    onClick={() => handleSendOS(order)} title="Enviar OS por WhatsApp">
                    <MessageCircle className="h-4 w-4" />
                  </Button>
                )}
                {order.client?.telefone && order.status === 'concluido' && (
                  <Button variant="ghost" size="icon" className="h-8 w-8 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50"
                    onClick={() => handleWhatsAppClick(order)} title="Notificar conclusão ao cliente">
                    <Send className="h-4 w-4" />
                  </Button>
                )}
                {order.status === 'concluido' && order.status_pagamento === 'pago' && (
                  <Button variant="ghost" size="icon" className="h-8 w-8 text-violet-600 dark:text-violet-400 hover:bg-violet-50 dark:hover:bg-violet-950/50"
                    onClick={() => handleRegisterInCashier(order.id)}
                    disabled={registeringCashier === order.id}
                    title="Lançar no caixa">
                    <Landmark className="h-4 w-4" />
                  </Button>
                )}
                <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => onView(order)}>
                  <Eye className="h-4 w-4" />
                </Button>
                <Button variant="ghost" size="icon" className="h-8 w-8 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50"
                  onClick={() => setDeleteId(order.id)}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )
        })}
      </div>

      {/* Desktop: table */}
      <div className="hidden sm:block bg-card rounded-lg border border-border overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-muted/50 border-b border-border">
              <tr>
                <th className="px-4 py-3 text-left">
                  <button
                    onClick={toggleSelectAll}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    {selectedOrders.size === orders.length ? (
                      <CheckSquare className="h-5 w-5" />
                    ) : (
                      <Square className="h-5 w-5" />
                    )}
                  </button>
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  #
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  Cliente
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  Status
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  Datas
                </th>
                <th className="px-6 py-3 text-right text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  Valor Total
                </th>
                <th className="px-6 py-3 text-right text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  Ações
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {orders.map((order) => {
                const overdue = isOverdue(order)
                const daysRemaining = getDaysRemaining(order)
                
                return (
                <tr key={order.id} className={`hover:bg-accent/50 ${overdue ? 'bg-red-50 dark:bg-red-950/20' : ''}`}>
                  <td className="px-4 py-4">
                    <button
                      onClick={() => toggleSelectOrder(order.id)}
                      className="text-muted-foreground hover:text-foreground"
                    >
                      {selectedOrders.has(order.id) ? (
                        <CheckSquare className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                      ) : (
                        <Square className="h-5 w-5" />
                      )}
                    </button>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="font-mono text-sm font-semibold text-foreground">
                        #{order.numero.toString().padStart(6, '0')}
                      </div>
                      {overdue && (
                        <div className="flex items-center gap-1 text-xs font-semibold text-red-600 dark:text-red-400 bg-red-100 dark:bg-red-950/50 px-2 py-1 rounded-full">
                          <AlertCircle className="h-3 w-3" />
                          ATRASADA
                        </div>
                      )}
                      {!overdue && daysRemaining !== null && daysRemaining >= 0 && daysRemaining <= 3 && order.status !== 'concluido' && order.status !== 'cancelado' && (
                        <div className="flex items-center gap-1 text-xs font-medium text-orange-600 dark:text-orange-400 bg-orange-100 dark:bg-orange-950/50 px-2 py-1 rounded-full">
                          <Clock className="h-3 w-3" />
                          {daysRemaining === 0 ? 'Hoje' : `${daysRemaining}d`}
                        </div>
                      )}
                      {order.status === 'concluido' && order.status_pagamento !== 'pago' && (
                        <button
                          type="button"
                          title="Clique para registrar pagamento"
                          onClick={() => { setSelectedPaymentMethodId(resolvePaymentMethodId(order.forma_pagamento)); setPaymentDate(new Date().toISOString().split('T')[0]); setPendingConcluir({ id: order.id, saldo: Number(order.valor_total || 0) - Number(order.valor_pago || 0) }) }}
                          className="flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-400 bg-amber-100 dark:bg-amber-950/50 hover:bg-amber-200 dark:hover:bg-amber-900/60 px-2 py-1 rounded-full cursor-pointer transition-colors"
                        >
                          <Banknote className="h-3 w-3" />
                          R$ {(Number(order.valor_total || 0) - Number(order.valor_pago || 0)).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} pendente
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex items-center">
                      <User className="h-4 w-4 text-muted-foreground mr-2" />
                      <div>
                        <div className="font-medium text-foreground">
                          {order.client?.nome || 'Cliente não informado'}
                        </div>
                        {order.client?.telefone && (
                          <div className="text-sm text-muted-foreground">
                            {order.client.telefone}
                          </div>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <select
                      value={order.status}
                      onChange={(e) => handleStatusChange(order.id, e.target.value as ServiceOrder['status'])}
                      className={`text-xs font-medium px-3 py-1 rounded-full border-0 cursor-pointer ${statusColors[order.status]}`}
                      disabled={updateOrder.isPending}
                    >
                      <option value="pendente">Pendente</option>
                      <option value="em_andamento">Em Andamento</option>
                      <option value="concluido">Concluído</option>
                      <option value="cancelado">Cancelado</option>
                    </select>
                  </td>
                  <td className="px-6 py-4">
                    <div className="text-sm space-y-1">
                      <div className="flex items-center text-muted-foreground">
                        <Calendar className="h-3 w-3 mr-1" />
                        Abertura: {fmtDate(order.data_abertura)}
                      </div>
                      {order.data_prevista && (
                        <div className="text-muted-foreground">
                          Previsão: {fmtDate(order.data_prevista)}
                        </div>
                      )}
                      {order.data_conclusao && (
                        <div className="text-green-600 dark:text-green-400">
                          Conclusão: {fmtDate(order.data_conclusao)}
                        </div>
                      )}
                    </div>
                  </td>
                  <td className="px-6 py-4 text-right">
                    <div className="flex items-center justify-end text-lg font-semibold text-green-600 dark:text-green-400">
                      R$ {Number(order.valor_total).toLocaleString('pt-BR', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </div>
                    {order.items && order.items.length > 0 && (
                      <div className="text-xs text-muted-foreground">
                        {order.items.length} {order.items.length === 1 ? 'item' : 'itens'}
                      </div>
                    )}
                  </td>
                  <td className="px-6 py-4 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => {
                          try {
                            generateThermalPDF(order, orgSettings?.name, orgData, destacarEmbalagem, mostrarHorarioRetirada)
                            toast.success('PDF gerado com sucesso!')
                          } catch (error) {
                            toast.error('Erro ao gerar PDF')
                          }
                        }}
                        title="Gerar PDF para impressora térmica"
                        className="text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/50"
                      >
                        <Printer className="h-4 w-4" />
                      </Button>
                      {order.client?.telefone && (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleSendOS(order)}
                          title="Enviar OS por WhatsApp"
                          className="text-green-600 dark:text-green-400 hover:text-green-700 dark:hover:text-green-300 hover:bg-green-50 dark:hover:bg-green-950/50"
                        >
                          <MessageCircle className="h-4 w-4" />
                        </Button>
                      )}
                      {order.status === 'concluido' && order.client?.telefone && (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleWhatsAppClick(order)}
                          title="Notificar conclusão ao cliente"
                          className="text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/50"
                        >
                          <Send className="h-4 w-4" />
                        </Button>
                      )}
                      {order.status === 'concluido' && order.status_pagamento === 'pago' && (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleRegisterInCashier(order.id)}
                          disabled={registeringCashier === order.id}
                          title="Lançar no caixa"
                          className="text-violet-600 dark:text-violet-400 hover:text-violet-700 dark:hover:text-violet-300 hover:bg-violet-50 dark:hover:bg-violet-950/50"
                        >
                          <Landmark className="h-4 w-4" />
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => onView(order)}
                      >
                        <Eye className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => setDeleteId(order.id)}
                        className="text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </td>
                </tr>
              )})}
            </tbody>
          </table>
        </div>
      </div>

      <AlertDialog open={!!deleteId} onOpenChange={() => setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirmar exclusão</AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja excluir esta ordem de serviço? Esta ação não pode ser
              desfeita e todos os itens serão removidos.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-red-600 hover:bg-red-700"
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={bulkDeletePending} onOpenChange={setBulkDeletePending}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirmar exclusão em lote</AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja excluir {selectedOrders.size}{' '}
              {selectedOrders.size === 1 ? 'ordem de serviço' : 'ordens de serviço'}? Esta ação não
              pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmBulkDelete}
              className="bg-red-600 hover:bg-red-700"
            >
              Excluir {selectedOrders.size} {selectedOrders.size === 1 ? 'ordem' : 'ordens'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={!!pendingConcluir} onOpenChange={() => setPendingConcluir(null)}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-md rounded-xl p-6">
          <DialogHeader className="mb-4">
            <DialogTitle className="flex items-center gap-3 text-base">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-amber-100 dark:bg-amber-950/60 shrink-0">
                <Banknote className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              </div>
              Confirmar conclusão
            </DialogTitle>
          </DialogHeader>

          {/* Saldo em destaque */}
          <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 mb-4">
            <p className="text-xs text-amber-600 dark:text-amber-400 font-semibold uppercase tracking-wider mb-1">
              Saldo em aberto
            </p>
            <p className="text-3xl font-bold text-amber-700 dark:text-amber-300 tabular-nums">
              R$ {pendingConcluir?.saldo.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
          </div>

          <DialogDescription className="text-sm font-medium text-foreground mb-3">
            A OS foi paga pelo cliente?
          </DialogDescription>

          {/* Forma de pagamento */}
          <div className="mb-3">
            <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
              Forma de pagamento
            </label>
            <select
              value={selectedPaymentMethodId}
              onChange={(e) => setSelectedPaymentMethodId(e.target.value)}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">Selecione...</option>
              {paymentMethods.map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
          </div>

          {/* Data do pagamento */}
          <div className="mb-4">
            <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
              Data do pagamento
            </label>
            <input
              type="date"
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          <div className="flex flex-col gap-2">
            <Button
              className="w-full gap-2 bg-green-600 hover:bg-green-700 text-white h-10"
              onClick={confirmConcluirPago}
              disabled={updateOrder.isPending || !selectedPaymentMethodId}
            >
              <CheckCircle2 className="h-4 w-4" />
              Sim — Lançar no caixa
            </Button>
            <Button
              variant="outline"
              className="w-full gap-2 border-amber-300 text-amber-700 hover:bg-amber-50 dark:border-amber-800 dark:text-amber-400 dark:hover:bg-amber-950/50 h-10"
              onClick={confirmConcluirReceivable}
              disabled={updateOrder.isPending}
            >
              <ReceiptText className="h-4 w-4" />
              Não — Gerar conta a receber
            </Button>
            <Button
              variant="ghost"
              className="w-full gap-2 text-muted-foreground hover:text-foreground h-10"
              onClick={confirmConcluirUndecided}
              disabled={updateOrder.isPending}
              title="Conclui a OS sem lançar no caixa nem gerar conta a receber — decida o pagamento depois pelo aviso de pendência"
            >
              <CircleDashed className="h-4 w-4" />
              Decidir depois
            </Button>
            <Button
              variant="ghost"
              className="w-full h-9 text-muted-foreground hover:text-foreground"
              onClick={() => setPendingConcluir(null)}
              disabled={updateOrder.isPending}
            >
              Cancelar
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
