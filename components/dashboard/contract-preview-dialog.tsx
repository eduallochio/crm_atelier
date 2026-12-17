'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Download, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'
import type { ServiceOrder } from '@/lib/validations/service-order'
import { getContractPdfPreview } from '@/lib/utils/contract-pdf'
import type { OrganizationData } from '@/lib/utils/thermal-printer'

interface ContractPreviewDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  order: ServiceOrder | null
  organizationName?: string
  orgData?: OrganizationData
  clausulaTexto?: string | null
}

/** Preview do contrato formal — mostra o PDF real num iframe, antes de baixar */
export function ContractPreviewDialog({
  open, onOpenChange, order, organizationName, orgData, clausulaTexto,
}: ContractPreviewDialogProps) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null)
  const [filename, setFilename] = useState('contrato.pdf')
  // guarda a URL atual numa ref para o cleanup do efeito seguinte sempre
  // revogar a URL certa, mesmo que o state ainda não tenha propagado
  const blobUrlRef = useRef<string | null>(null)

  useEffect(() => {
    if (!open || !order) return
    try {
      const { blobUrl: url, filename: name } = getContractPdfPreview(order, organizationName, orgData, clausulaTexto)
      setBlobUrl(url)
      setFilename(name)
      blobUrlRef.current = url
    } catch {
      toast.error('Erro ao gerar preview do contrato')
      onOpenChange(false)
    }
    return () => {
      if (blobUrlRef.current) { URL.revokeObjectURL(blobUrlRef.current); blobUrlRef.current = null }
      setBlobUrl(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, order?.id])

  const handleDownload = () => {
    if (!blobUrl) return
    const a = document.createElement('a')
    a.href = blobUrl
    a.download = filename
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
  }

  if (!open) return null

  const content = (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-[2px]" onClick={() => onOpenChange(false)} />
      <div className="relative flex flex-col w-full max-w-3xl h-[92vh] bg-background rounded-xl shadow-2xl border border-border overflow-hidden">
        <div className="shrink-0 px-6 pt-5 pb-3 border-b border-border">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold">Preview do Contrato</h2>
              <p className="text-sm text-muted-foreground mt-0.5">Confira antes de baixar</p>
            </div>
            <button onClick={() => onOpenChange(false)} className="p-1.5 rounded-md hover:bg-muted transition-colors">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 bg-muted/30">
          {blobUrl ? (
            <iframe src={blobUrl} title="Preview do contrato" className="w-full h-full border-0" />
          ) : (
            <div className="flex items-center justify-center h-full text-sm text-muted-foreground">Gerando preview...</div>
          )}
        </div>

        <div className="shrink-0 border-t border-border px-6 py-4">
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              <X className="h-4 w-4 mr-1.5" /> Fechar
            </Button>
            <Button type="button" size="sm" onClick={handleDownload} disabled={!blobUrl}>
              <Download className="h-4 w-4 mr-1.5" /> Baixar contrato
            </Button>
          </div>
        </div>
      </div>
    </div>
  )

  return createPortal(content, document.body)
}
