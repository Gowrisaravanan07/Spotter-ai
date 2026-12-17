import { Wind, CloudRain, Snowflake, Clock, ShieldCheck } from 'lucide-react'
import type { RouteOption } from '../types/routing'
import { RISK_COLORS, formatDuration, formatEta } from '../utils/riskStyles'

interface RouteTelemetryBarProps {
  route: RouteOption
  loadWeightLb: number
}

export function RouteTelemetryBar({ route, loadWeightLb }: RouteTelemetryBarProps) {
  const peakWind = Math.max(...route.checkpoints.map((c) => c.weather.wind_mph), 0)
  const peakRain = Math.max(...route.checkpoints.map((c) => c.weather.rain_in_hr), 0)
  const peakSnow = Math.max(...route.checkpoints.map((c) => c.weather.snow_in_hr), 0)
  const finalEta = route.checkpoints[route.checkpoints.length - 1]?.eta_iso
  const maxRiskStyle = RISK_COLORS[route.risk_summary.max_risk]

  return (
    <div className="pointer-events-auto hidden flex-wrap items-center gap-4 rounded-xl border border-white/10 bg-[#0b111e]/90 px-4 py-2 text-xs shadow-xl backdrop-blur-xl xl:flex">
      <div className="flex items-center gap-2 border-r border-white/10 pr-4">
        <ShieldCheck className="h-4 w-4 text-teal-400" />
        <div>
          <div className="text-[10px] uppercase tracking-wider text-slate-400">
            Selected Route
          </div>
          <div className="max-w-[180px] truncate font-semibold text-slate-100">
            {route.name}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5 tabular-nums">
        <Clock className="h-3.5 w-3.5 text-slate-400" />
        <div>
          <span className="text-slate-400">ETA: </span>
          <span className="font-semibold text-slate-100">
            {finalEta ? formatEta(finalEta) : formatDuration(route.duration_minutes)}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-1.5 tabular-nums">
        <Wind className="h-3.5 w-3.5 text-sky-400" />
        <span>
          Peak <strong className="text-slate-100">{peakWind} mph</strong>
        </span>
      </div>

      <div className="flex items-center gap-1.5 tabular-nums">
        <CloudRain className="h-3.5 w-3.5 text-cyan-400" />
        <span>
          <strong className="text-slate-100">{peakRain} in/hr</strong>
        </span>
      </div>

      <div className="flex items-center gap-1.5 tabular-nums">
        <Snowflake className="h-3.5 w-3.5 text-indigo-300" />
        <span>
          <strong className="text-slate-100">{peakSnow} in/hr</strong>
        </span>
      </div>

      <div className="flex items-center gap-2 border-l border-white/10 pl-3">
        <span className="text-[11px] text-slate-400 tabular-nums">
          {loadWeightLb.toLocaleString()} lb
        </span>
        <span
          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${maxRiskStyle.bg} ${maxRiskStyle.text} ${maxRiskStyle.border}`}
        >
          Max {route.risk_summary.max_risk}
        </span>
      </div>
    </div>
  )
}
