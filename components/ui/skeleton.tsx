import { cn } from "@/lib/utils"

// Skeleton com tema de corte e costura: em vez do pulso cinza genérico, uma
// linha pontilhada terracota "costura" o contorno do bloco, como pontos de
// máquina de costura sendo dados — mesma assinatura visual do stroke-dasharray
// animado da ilustração da landing (components/landing/atelier/sewing-machine.tsx).
function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("relative overflow-hidden rounded-md bg-muted", className)}
      {...props}
    >
      {/* overflow-hidden do pai corta os cantos conforme o raio do className recebido */}
      <svg className="absolute inset-px h-[calc(100%-2px)] w-[calc(100%-2px)]" preserveAspectRatio="none" aria-hidden="true">
        <rect
          className="skeleton-stitch-rect fill-none stroke-primary opacity-50"
          x="0" y="0" width="100%" height="100%"
          strokeWidth="2"
        />
      </svg>
    </div>
  )
}

export { Skeleton }
