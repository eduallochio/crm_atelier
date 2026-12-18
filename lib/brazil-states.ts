import brazilMap from '@svg-maps/brazil'

interface SvgMapLocation {
  id: string
  name: string
  path: string
}
const brazil = brazilMap as unknown as { viewBox: string; locations: SvgMapLocation[] }

// Lista de UFs derivada do mesmo pacote usado pelo mapa (BrazilMap), pra
// nunca divergir entre o mapa e os filtros que usam UF em outras telas
// (ex: select de estado em /admin/organizations).
export const BRAZIL_STATES: { uf: string; name: string }[] = brazil.locations
  .map((loc) => ({ uf: loc.id.toUpperCase(), name: loc.name }))
  .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
