import { cn } from '@/lib/utils'

interface LoaderProps {
  className?: string
  size?: 'sm' | 'md' | 'lg'
  text?: string
}

const sizeMap = { sm: 'h-5 w-5', md: 'h-8 w-8', lg: 'h-11 w-11' }

// Carretel de linha girando no lugar do spinner genérico — tema de
// corte e costura (ver components/ui/skeleton.tsx para a mesma ideia
// aplicada aos blocos de skeleton).
export function Loader({ className, size = 'md', text }: LoaderProps) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-3 p-8 text-muted-foreground', className)}>
      <svg
        className={cn('animate-spin motion-reduce:animate-none', sizeMap[size])}
        viewBox="0 0 48 48"
        role="img"
        aria-label="Carregando"
        style={{ animationDuration: '1.4s' }}
      >
        <ellipse cx="24" cy="10" rx="17" ry="4" fill="none" stroke="currentColor" strokeWidth="2" opacity=".55" />
        <ellipse cx="24" cy="38" rx="17" ry="4" fill="none" stroke="currentColor" strokeWidth="2" opacity=".55" />
        <line x1="7" y1="10" x2="7" y2="38" stroke="currentColor" strokeWidth="2" opacity=".85" />
        <line x1="41" y1="10" x2="41" y2="38" stroke="currentColor" strokeWidth="2" opacity=".85" />
        <g stroke="currentColor" strokeWidth="1.4" strokeDasharray="2 3" opacity=".85">
          <line x1="9" y1="15" x2="39" y2="19" />
          <line x1="9" y1="21" x2="39" y2="25" />
          <line x1="9" y1="27" x2="39" y2="31" />
          <line x1="9" y1="33" x2="39" y2="37" />
        </g>
      </svg>
      {text && <p className="text-sm">{text}</p>}
    </div>
  )
}
