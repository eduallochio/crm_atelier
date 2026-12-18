'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Card } from '@/components/ui/card'
import { Popover, PopoverContent, PopoverAnchor } from '@/components/ui/popover'
import { MapPin, Loader2, ArrowRight } from 'lucide-react'
// @svg-maps/brazil não expõe um .d.ts resolvível pelo nosso tsconfig —
// tipagem mínima aqui, só com o que o componente de fato usa.
import brazilMap from '@svg-maps/brazil'

interface SvgMapLocation {
  id: string
  name: string
  path: string
}
const brazil = brazilMap as unknown as { viewBox: string; locations: SvgMapLocation[] }

interface BrazilMapProps {
  dataAll: Record<string, number>
  dataFree: Record<string, number>
  dataPaid: Record<string, number>
  noStateCountAll: number
  noStateCountFree: number
  noStateCountPaid: number
}

type PlanFilter = 'all' | 'free' | 'paid'
const PLAN_FILTER_LABELS: Record<PlanFilter, string> = { all: 'Todos', free: 'Free', paid: 'Pagantes' }
const PLAN_LABELS: Record<string, string> = { free: 'Free', pro: 'Pro', enterprise: 'Enterprise' }

interface OrgListItem { id: string; name: string; plan: string }
interface SelectedState { uf: string; name: string; count: number; rect: DOMRect }

// Máximo de nomes mostrados dentro do popover antes de truncar com "+N" —
// um popover não é lugar pra rolar uma lista de dezenas de organizações,
// pra isso existe o link "Ver todas" que leva à tabela completa.
const POPOVER_MAX_ITEMS = 8

// Escala de 5 degraus de uma cor só — suficiente pra um mapa coroplético
// de intensidade, sem precisar de paleta multicor. Índice 0 nunca é usado
// aqui (estado sem dado cai no fallback cinza, ver COLOR_EMPTY abaixo).
const COLOR_SCALE = ['#dbeafe', '#93c5fd', '#60a5fa', '#3b82f6', '#1d4ed8']
const COLOR_EMPTY = '#e5e7eb' // gray-200

export function BrazilMap({ dataAll, dataFree, dataPaid, noStateCountAll, noStateCountFree, noStateCountPaid }: BrazilMapProps) {
  const router = useRouter()
  const [planFilter, setPlanFilter] = useState<PlanFilter>('all')
  const [selected, setSelected] = useState<SelectedState | null>(null)
  const [orgs, setOrgs] = useState<OrgListItem[]>([])
  const [loadingOrgs, setLoadingOrgs] = useState(false)
  const data = planFilter === 'free' ? dataFree : planFilter === 'paid' ? dataPaid : dataAll
  const noStateCount = planFilter === 'free' ? noStateCountFree : planFilter === 'paid' ? noStateCountPaid : noStateCountAll
  const entries = Object.entries(data)
  const max = entries.length > 0 ? Math.max(...entries.map(([, v]) => v)) : 0
  const hasData = entries.length > 0 && max > 0

  const colorFor = (uf: string) => {
    const value = data[uf] ?? 0
    if (value === 0) return COLOR_EMPTY
    // round (não ceil): um valor bem baixo precisa poder cair no degrau 0
    // (o mais claro da escala), senão todo estado com pouca atividade
    // empata visualmente no degrau 1, perdendo a distinção mais comum
    // (a maioria dos estados tem só 1-2 organizações hoje).
    const step = Math.min(COLOR_SCALE.length - 1, Math.round((value / max) * (COLOR_SCALE.length - 1)))
    return COLOR_SCALE[step]
  }

  const openStatePopover = async (uf: string, name: string, count: number, target: Element) => {
    setSelected({ uf, name, count, rect: target.getBoundingClientRect() })
    if (count === 0) { setOrgs([]); return }
    setLoadingOrgs(true)
    try {
      const res = await fetch(`/api/admin/organizations/by-state?uf=${uf}&plan=${planFilter}`)
      setOrgs(res.ok ? await res.json() : [])
    } catch {
      setOrgs([])
    } finally {
      setLoadingOrgs(false)
    }
  }

  return (
    <Card className="p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h3 className="text-lg font-semibold">Distribuição Geográfica</h3>
          <p className="text-sm text-muted-foreground">Organizações por estado</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center rounded-md border border-border p-0.5 text-sm">
            {(Object.keys(PLAN_FILTER_LABELS) as PlanFilter[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => { setPlanFilter(key); setSelected(null) }}
                className={`rounded px-3 py-1 transition-colors ${
                  planFilter === key
                    ? 'bg-blue-500 text-white'
                    : 'text-muted-foreground hover:bg-muted'
                }`}
              >
                {PLAN_FILTER_LABELS[key]}
              </button>
            ))}
          </div>
          <MapPin className="h-5 w-5 text-blue-500" />
        </div>
      </div>

      {hasData ? (
        <>
          <svg viewBox={brazil.viewBox} className="w-full max-h-[420px] mx-auto">
            {brazil.locations.map((loc) => {
              const uf = loc.id.toUpperCase()
              const count = data[uf] ?? 0
              return (
                <path
                  key={loc.id}
                  d={loc.path}
                  fill={colorFor(uf)}
                  stroke="var(--border)"
                  strokeWidth={1}
                  className="cursor-pointer transition-colors hover:opacity-80"
                  role="button"
                  tabIndex={0}
                  aria-label={`${loc.name}: ${count} organizaç${count === 1 ? 'ão' : 'ões'}`}
                  onClick={(e) => openStatePopover(uf, loc.name, count, e.currentTarget)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      openStatePopover(uf, loc.name, count, e.currentTarget)
                    }
                  }}
                >
                  <title>{loc.name}: {count} organizaç{count === 1 ? 'ão' : 'ões'} (clique para ver)</title>
                </path>
              )
            })}
          </svg>

          <Popover open={selected !== null} onOpenChange={(open) => { if (!open) setSelected(null) }}>
            {selected && (
              <PopoverAnchor
                virtualRef={{ current: { getBoundingClientRect: () => selected.rect } }}
              />
            )}
            {selected && (
              <PopoverContent className="w-72" onOpenAutoFocus={(e) => e.preventDefault()}>
                <p className="font-semibold mb-1">{selected.name}</p>
                <p className="text-xs text-muted-foreground mb-3">
                  {selected.count} organizaç{selected.count === 1 ? 'ão' : 'ões'}
                  {planFilter !== 'all' ? ` (${PLAN_FILTER_LABELS[planFilter].toLowerCase()})` : ''}
                </p>

                {loadingOrgs ? (
                  <div className="flex items-center justify-center py-4 text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" />
                  </div>
                ) : selected.count === 0 ? (
                  <p className="text-sm text-muted-foreground">Nenhuma organização aqui.</p>
                ) : (
                  <ul className="space-y-1.5 text-sm">
                    {orgs.slice(0, POPOVER_MAX_ITEMS).map((org) => (
                      <li key={org.id} className="flex items-center justify-between gap-2">
                        <span className="truncate">{org.name}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">{PLAN_LABELS[org.plan] ?? org.plan}</span>
                      </li>
                    ))}
                    {orgs.length > POPOVER_MAX_ITEMS && (
                      <li className="text-xs text-muted-foreground">+{orgs.length - POPOVER_MAX_ITEMS} outras</li>
                    )}
                  </ul>
                )}

                <button
                  type="button"
                  onClick={() => router.push(`/admin/organizations?uf=${selected.uf}`)}
                  className="mt-3 flex items-center gap-1 text-sm font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400"
                >
                  Ver {selected.count > 0 ? `todas as ${selected.count} organizações` : 'na tabela'}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </PopoverContent>
            )}
          </Popover>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <div className="flex items-center gap-1.5">
              <span>Menos</span>
              {[COLOR_EMPTY, ...COLOR_SCALE].map((color, i) => (
                <span key={i} className="h-3 w-5 rounded-sm" style={{ backgroundColor: color }} />
              ))}
              <span>Mais</span>
            </div>
            {noStateCount > 0 && (
              <span>
                {noStateCount} organizaç{noStateCount === 1 ? 'ão' : 'ões'}
                {planFilter !== 'all' ? ` (${PLAN_FILTER_LABELS[planFilter].toLowerCase()})` : ''} sem UF cadastrada
              </span>
            )}
          </div>
        </>
      ) : (
        <div className="h-64 flex items-center justify-center border-2 border-dashed border-muted rounded-lg">
          <p className="text-sm text-muted-foreground">Nenhuma organização com UF cadastrada</p>
        </div>
      )}
    </Card>
  )
}
