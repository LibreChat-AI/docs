import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

const STAGES = { beta: 'beta', experimental: 'experimental' } as const

/**
 * Says in words whether a feature works after the update alone. A stage is only ever shown behind
 * the availability ("Admin turns it on, beta"), so "beta" can not be read as "already on".
 * `children` replace that text, for an npm package or in a list whose own label says the rest.
 */
export function Availability({
  on = false,
  stage,
  className,
  children,
}: {
  /** Regular users have it as soon as the server is updated. */
  on?: boolean
  stage?: keyof typeof STAGES
  className?: string
  children?: ReactNode
}) {
  return (
    <span
      className={cn(
        'inline-block whitespace-nowrap rounded-md border border-border px-1.5 align-[0.08em] text-xs font-medium leading-5',
        on ? 'bg-background text-foreground' : 'bg-muted text-muted-foreground',
        className,
      )}
    >
      {children ?? (on ? 'Works right away' : 'Admin turns it on')}
      {!children && stage && `, ${STAGES[stage]}`}
    </span>
  )
}
