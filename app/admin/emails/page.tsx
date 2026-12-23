'use client'

import { useState, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Eye, Send, Loader2, Check, ChevronsUpDown, Mail } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { EmailPreviewDialog } from '@/components/admin/email-preview-dialog'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogAction,
  AlertDialogCancel,
} from '@/components/ui/alert-dialog'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'
import { EMAIL_TEMPLATES, type EmailTemplateInfo } from '@/lib/campaigns/email-templates'

interface OrgLookup {
  id: string
  name: string
  plan: string
  ownerName: string | null
}

function useOrganizationsLookup() {
  return useQuery<OrgLookup[]>({
    queryKey: ['admin-organizations-lookup'],
    queryFn: async () => {
      const r = await fetch('/api/admin/organizations/lookup')
      if (!r.ok) throw new Error('Erro ao buscar organizações')
      return r.json()
    },
  })
}

/** Central de Emails: preview de todos os templates + reenvio manual para uma organização */
export default function AdminEmailsPage() {
  const [previewTemplate, setPreviewTemplate] = useState<string | null>(null)
  const [sendTemplate, setSendTemplate] = useState<EmailTemplateInfo | null>(null)

  const transacionais = EMAIL_TEMPLATES.filter((t) => t.group === 'transacional')
  const marketing = EMAIL_TEMPLATES.filter((t) => t.group === 'marketing')

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold flex items-center gap-2">
          <Mail className="h-5 w-5" aria-hidden="true" />
          Central de Emails
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Visualize qualquer template do sistema e reenvie manualmente quando precisar.
        </p>
      </div>

      <TemplateSection
        title="Transacionais"
        description="Disparados automaticamente pelo sistema (cadastro, pagamento, limites do plano)"
        templates={transacionais}
        onPreview={setPreviewTemplate}
        onSend={setSendTemplate}
      />

      <TemplateSection
        title="Marketing e retenção"
        description="Campanhas de reengajamento — critério e envio em massa também disponíveis em /admin/campaigns"
        templates={marketing}
        onPreview={setPreviewTemplate}
        onSend={setSendTemplate}
      />

      <EmailPreviewDialog
        open={previewTemplate !== null}
        onOpenChange={(open) => !open && setPreviewTemplate(null)}
        fetchUrl={previewTemplate ? `/api/admin/emails/${previewTemplate}/preview` : ''}
      />

      {sendTemplate && (
        <SendEmailDialog template={sendTemplate} onClose={() => setSendTemplate(null)} />
      )}
    </div>
  )
}

function TemplateSection({ title, description, templates, onPreview, onSend }: {
  title: string
  description: string
  templates: EmailTemplateInfo[]
  onPreview: (key: string) => void
  onSend: (template: EmailTemplateInfo) => void
}) {
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{title}</h2>
        <p className="text-xs text-muted-foreground mt-0.5">{description}</p>
      </div>
      <div className="border border-border rounded-xl divide-y divide-border overflow-hidden">
        {templates.map((t) => (
          <div key={t.key} className="flex items-center justify-between gap-3 px-4 py-3 bg-card">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-medium text-sm truncate">{t.label}</span>
              {!t.reenviavel && (
                <Badge variant="outline" className="text-[10px] text-muted-foreground">Só preview</Badge>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button type="button" variant="outline" size="sm" onClick={() => onPreview(t.key)}>
                <Eye className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                Visualizar
              </Button>
              {t.reenviavel && (
                <Button type="button" variant="outline" size="sm" onClick={() => onSend(t)}>
                  <Send className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                  Enviar
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

function SendEmailDialog({ template, onClose }: { template: EmailTemplateInfo; onClose: () => void }) {
  const { data: orgs = [], isLoading: loadingOrgs } = useOrganizationsLookup()
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [sending, setSending] = useState(false)

  const selectedOrg = useMemo(() => orgs.find((o) => o.id === selectedOrgId) ?? null, [orgs, selectedOrgId])

  const filtered = useMemo(() => {
    if (!search) return orgs
    const q = search.toLowerCase()
    return orgs.filter((o) => o.name.toLowerCase().includes(q) || o.ownerName?.toLowerCase().includes(q))
  }, [orgs, search])

  async function handleConfirm() {
    if (!selectedOrgId) return
    setSending(true)
    try {
      const endpoint = template.campaignType
        ? `/api/admin/campaigns/${template.campaignType}`
        : `/api/admin/emails/${template.key}/send`
      const body = template.campaignType
        ? { organization_ids: [selectedOrgId] }
        : { organization_id: selectedOrgId }

      const r = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await r.json()

      if (!r.ok) {
        toast.error(data.error ?? 'Erro ao enviar o email')
        return
      }
      // Rota de campanhas retorna { sent, skipped, results }; a de emails
      // transacionais retorna { sent: true } — "skipped > 0 e sent === 0"
      // só é possível na primeira (a organização não bate mais o critério
      // no momento do envio, ex: já tem atividade ou já se descadastrou)
      if (typeof data.sent === 'number' && data.sent === 0) {
        toast.error('Esta organização não atende mais o critério da campanha (ela pode ter ficado ativa ou se descadastrado).')
        return
      }

      toast.success('Email enviado!')
      setConfirming(false)
      onClose()
    } catch {
      toast.error('Erro ao enviar o email')
    } finally {
      setSending(false)
    }
  }

  return (
    <>
      <AlertDialog open={!confirming} onOpenChange={(v) => !v && onClose()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Enviar &quot;{template.label}&quot;</AlertDialogTitle>
            <AlertDialogDescription>Escolha a organização que vai receber este email.</AlertDialogDescription>
          </AlertDialogHeader>

          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="outline"
                role="combobox"
                aria-expanded={open}
                className="w-full justify-between font-normal"
                disabled={loadingOrgs}
              >
                {selectedOrg ? `${selectedOrg.name}${selectedOrg.ownerName ? ` — ${selectedOrg.ownerName}` : ''}` : 'Buscar organização...'}
                <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" aria-hidden="true" />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
              <Command shouldFilter={false}>
                <CommandInput placeholder="Buscar por nome do ateliê ou da dona..." value={search} onValueChange={setSearch} />
                <CommandList>
                  <CommandEmpty>Nenhuma organização encontrada.</CommandEmpty>
                  <CommandGroup>
                    {filtered.map((o) => (
                      <CommandItem
                        key={o.id}
                        value={o.id}
                        onSelect={() => {
                          setSelectedOrgId(o.id)
                          setOpen(false)
                          setSearch('')
                        }}
                      >
                        <Check className={cn('mr-2 h-4 w-4', selectedOrgId === o.id ? 'opacity-100' : 'opacity-0')} aria-hidden="true" />
                        <div className="flex flex-col">
                          <span>{o.name}</span>
                          <span className="text-xs text-muted-foreground">{o.ownerName ?? 'sem dona cadastrada'} · {o.plan}</span>
                        </div>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>

          <AlertDialogFooter>
            <AlertDialogCancel onClick={onClose}>Cancelar</AlertDialogCancel>
            <AlertDialogAction disabled={!selectedOrgId} onClick={() => setConfirming(true)}>
              Continuar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirmar envio</AlertDialogTitle>
            <AlertDialogDescription>
              Enviar &quot;{template.label}&quot; para <b>{selectedOrg?.ownerName ?? 'a responsável'}</b>, do ateliê{' '}
              <b>{selectedOrg?.name}</b>?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={sending} onClick={() => setConfirming(false)}>Voltar</AlertDialogCancel>
            <AlertDialogAction disabled={sending} onClick={handleConfirm}>
              {sending ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" aria-hidden="true" /> : <Send className="h-4 w-4 mr-1.5" aria-hidden="true" />}
              Enviar agora
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
