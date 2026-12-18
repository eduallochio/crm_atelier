'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Card } from '@/components/ui/card'
import { MapPin } from 'lucide-react'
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

// Escala de 5 degraus de uma cor só — suficiente pra um mapa coroplético
// de intensidade, sem precisar de paleta multicor. Índice 0 nunca é usado
// aqui (estado sem dado cai no fallback cinza, ver COLOR_EMPTY abaixo).
const COLOR_SCALE = ['#dbeafe', '#93c5fd', '#60a5fa', '#3b82f6', '#1d4ed8']
const COLOR_EMPTY = '#e5e7eb' // gray-200

export function BrazilMap({ dataAll, dataFree, dataPaid, noStateCountAll, noStateCountFree, noStateCountPaid }: BrazilMapProps) {
  const router = useRouter()
  const [planFilter, setPlanFilter] = useState<PlanFilter>('all')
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
                onClick={() => setPlanFilter(key)}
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
                  onClick={() => router.push(`/admin/organizations?uf=${uf}`)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      router.push(`/admin/organizations?uf=${uf}`)
                    }
                  }}
                >
                  <title>{loc.name}: {count} organizaç{count === 1 ? 'ão' : 'ões'} (clique para filtrar)</title>
                </path>
              )
            })}
          </svg>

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
