import type { RiskLevel } from '../types/routing'

export const RISK_COLORS: Record<
  RiskLevel,
  { hex: string; bg: string; text: string; border: string; badge: string }
> = {
  Low: {
    hex: '#10b981',
    bg: 'bg-emerald-500/15',
    text: 'text-emerald-300',
    border: 'border-emerald-500/40',
    badge: 'bg-emerald-500 text-slate-950',
  },
  Moderate: {
    hex: '#f59e0b',
    bg: 'bg-amber-500/15',
    text: 'text-amber-300',
    border: 'border-amber-500/40',
    badge: 'bg-amber-400 text-slate-950',
  },
  High: {
    hex: '#f97316',
    bg: 'bg-orange-500/15',
    text: 'text-orange-300',
    border: 'border-orange-500/40',
    badge: 'bg-orange-500 text-slate-950',
  },
  Severe: {
    hex: '#ef4444',
    bg: 'bg-red-500/15',
    text: 'text-red-300',
    border: 'border-red-500/40',
    badge: 'bg-red-500 text-white',
  },
  'No Travel': {
    hex: '#d946ef',
    bg: 'bg-fuchsia-500/20',
    text: 'text-fuchsia-300',
    border: 'border-fuchsia-500/50',
    badge: 'bg-fuchsia-500 text-white',
  },
}

export function formatDuration(minutes: number): string {
  const totalMins = Math.round(minutes)
  const h = Math.floor(totalMins / 60)
  const m = totalMins % 60
  if (h === 0) return `${m}m`
  return `${h}h ${m}m`
}

export function formatEta(isoString: string): string {
  const d = new Date(isoString)
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}
