import { useState } from 'react'
import {
  Award,
  Clock,
  Route as RouteIcon,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Gauge,
} from 'lucide-react'
import type { Checkpoint, RouteOption } from '../types/routing'
import { RISK_COLORS, formatDuration, formatEta } from '../utils/riskStyles'

interface RouteSummaryCardProps {
  route: RouteOption
  selected: boolean
  onSelect: () => void
  onFocusCheckpoint: (cp: Checkpoint) => void
}

export function RouteSummaryCard({
  route,
  selected,
  onSelect,
  onFocusCheckpoint,
}: RouteSummaryCardProps) {
  const [expanded, setExpanded] = useState(route.is_recommended)
  const { risk_summary: sum } = route
  const maxStyle = RISK_COLORS[sum.max_risk]
  const totalMiles = Math.max(1, route.distance_miles)

  const segments = [
    { label: 'Low', miles: sum.low_miles, color: 'bg-emerald-500' },
    { label: 'Moderate', miles: sum.moderate_miles, color: 'bg-amber-400' },
    { label: 'High', miles: sum.high_miles, color: 'bg-orange-500' },
    { label: 'Severe', miles: sum.severe_miles, color: 'bg-red-500' },
    { label: 'No Travel', miles: sum.no_travel_miles, color: 'bg-fuchsia-500' },
  ]

  return (
    <div
      onClick={onSelect}
      className={`cursor-pointer rounded-xl border p-3.5 transition-all ${
        selected
          ? 'border-teal-400/60 bg-[#10192b] shadow-lg shadow-black/40 ring-1 ring-teal-400/20'
          : 'border-white/10 bg-[#0b111e]/80 hover:border-white/20 hover:bg-[#0f172a]'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-300">
              OPT {route.rank}
            </span>
            {route.is_recommended && (
              <span className="inline-flex items-center gap-1 rounded-full bg-teal-500/15 px-2 py-0.5 text-[10px] font-semibold text-teal-300 ring-1 ring-teal-500/35">
                <Award className="h-3 w-3" /> Recommended
              </span>
            )}
            {sum.has_no_travel && (
              <span className="inline-flex items-center gap-1 rounded-full bg-fuchsia-500/15 px-2 py-0.5 text-[10px] font-semibold text-fuchsia-300 ring-1 ring-fuchsia-500/35">
                <AlertTriangle className="h-3 w-3" /> No Travel
              </span>
            )}
          </div>
          <h3 className="mt-1.5 truncate text-sm font-semibold tracking-tight text-slate-100">
            {route.name}
          </h3>
        </div>

        <span
          className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${maxStyle.bg} ${maxStyle.text} ${maxStyle.border}`}
        >
          {sum.max_risk}
        </span>
      </div>

      {route.is_recommended && route.recommendation_reason && (
        <p className="mt-1.5 text-[11px] leading-relaxed text-teal-300/90">
          {route.recommendation_reason}
        </p>
      )}

      <div className="mt-3 grid grid-cols-3 gap-2 border-y border-white/5 py-2 text-xs tabular-nums text-slate-300">
        <div className="flex items-center gap-1.5">
          <RouteIcon className="h-3.5 w-3.5 text-slate-500" />
          <span className="font-medium">{route.distance_miles} mi</span>
        </div>
        <div className="flex items-center gap-1.5">
          <Clock className="h-3.5 w-3.5 text-slate-500" />
          <span className="font-medium">{formatDuration(route.duration_minutes)}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <Gauge className="h-3.5 w-3.5 text-slate-500" />
          <span className="font-medium">Avg {sum.average_risk.toFixed(2)}</span>
        </div>
      </div>

      {/* Stacked Risk Mileage Bar */}
      <div className="mt-2.5 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
        {segments.map(
          (seg) =>
            seg.miles > 0 && (
              <div
                key={seg.label}
                style={{ width: `${(seg.miles / totalMiles) * 100}%` }}
                className={seg.color}
                title={`${seg.label}: ${seg.miles} mi`}
              />
            )
        )}
      </div>

      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] tabular-nums text-slate-400">
        {sum.no_travel_miles > 0 && (
          <span className="text-fuchsia-300">No Travel {sum.no_travel_miles} mi</span>
        )}
        {sum.severe_miles > 0 && (
          <span className="text-red-300">Severe {sum.severe_miles} mi</span>
        )}
        {sum.high_miles > 0 && (
          <span className="text-orange-300">High {sum.high_miles} mi</span>
        )}
        {sum.moderate_miles > 0 && (
          <span className="text-amber-300">Mod {sum.moderate_miles} mi</span>
        )}
        <span className="text-emerald-300">Low {sum.low_miles} mi</span>
      </div>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          setExpanded((prev) => !prev)
        }}
        className="mt-2.5 flex w-full items-center justify-between pt-1.5 text-[11px] font-medium text-slate-400 transition hover:text-slate-200"
      >
        <span>{route.checkpoints.length} Weather Checkpoints</span>
        {expanded ? (
          <ChevronUp className="h-3.5 w-3.5" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5" />
        )}
      </button>

      {expanded && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="mt-2 max-h-56 overflow-y-auto rounded-lg border border-white/10 bg-[#070b14]"
        >
          <table className="w-full text-left text-[11px] tabular-nums">
            <thead className="sticky top-0 bg-[#0d1422] text-[10px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-2.5 py-1.5">Mile</th>
                <th className="px-2 py-1.5">ETA</th>
                <th className="px-2 py-1.5">Wind</th>
                <th className="px-2 py-1.5">Precip</th>
                <th className="px-2.5 py-1.5">Risk</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5 text-slate-300">
              {route.checkpoints.map((cp) => {
                const st = RISK_COLORS[cp.risk_level]
                return (
                  <tr
                    key={cp.index}
                    onClick={() => {
                      onSelect()
                      onFocusCheckpoint(cp)
                    }}
                    className="cursor-pointer transition hover:bg-white/5"
                    title="Click to focus checkpoint on map"
                  >
                    <td className="px-2.5 py-1.5 font-mono text-slate-200">
                      {cp.distance_miles}
                    </td>
                    <td className="px-2 py-1.5 text-slate-400">
                      {formatEta(cp.eta_iso)}
                    </td>
                    <td className="px-2 py-1.5">{cp.weather.wind_mph} mph</td>
                    <td className="px-2 py-1.5">
                      {cp.weather.snow_in_hr > 0
                        ? `${cp.weather.snow_in_hr}" snow`
                        : `${cp.weather.rain_in_hr}" rain`}
                    </td>
                    <td className="px-2.5 py-1.5">
                      <span
                        className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ${st.bg} ${st.text}`}
                      >
                        {cp.risk_level}
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
