import {
  Play,
  Pause,
  Eye,
  EyeOff,
  Wind,
  CloudRain,
  Snowflake,
  ShieldAlert,
} from 'lucide-react'
import type { HeatmapData, HeatmapMetric, RiskLevel } from '../types/routing'
import { RISK_COLORS } from '../utils/riskStyles'

interface ForecastSliderProps {
  heatmap: HeatmapData
  hourOffset: number
  onChangeHour: (h: number) => void
  isPlaying: boolean
  onTogglePlay: () => void
  metric: HeatmapMetric
  onChangeMetric: (m: HeatmapMetric) => void
  showHeatmap: boolean
  onToggleHeatmap: () => void
}

const METRICS: { id: HeatmapMetric; label: string; icon: typeof Wind }[] = [
  { id: 'risk', label: 'Risk', icon: ShieldAlert },
  { id: 'wind', label: 'Wind', icon: Wind },
  { id: 'rain', label: 'Rain', icon: CloudRain },
  { id: 'snow', label: 'Snow', icon: Snowflake },
]

const SCORE_TO_LEVEL: Record<number, RiskLevel> = {
  1: 'Low',
  2: 'Moderate',
  3: 'High',
  4: 'Severe',
  5: 'No Travel',
}

export function ForecastSlider({
  heatmap,
  hourOffset,
  onChangeHour,
  isPlaying,
  onTogglePlay,
  metric,
  onChangeMetric,
  showHeatmap,
  onToggleHeatmap,
}: ForecastSliderProps) {
  const targetTime = new Date(
    new Date(heatmap.base_time_iso).getTime() + hourOffset * 3600 * 1000
  )
  const formattedTime = targetTime.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })

  // Compute live peak weather across the region at the selected hourOffset
  const hIdx = Math.max(0, Math.min(48, hourOffset))
  let maxRiskScore = 1
  let peakWind = 0
  let peakRain = 0
  let peakSnow = 0

  for (const pt of heatmap.points) {
    const r = pt.risk?.[hIdx] ?? 1
    const w = pt.wind?.[hIdx] ?? 0
    const rn = pt.rain?.[hIdx] ?? 0
    const sn = pt.snow?.[hIdx] ?? 0
    if (r > maxRiskScore) maxRiskScore = r
    if (w > peakWind) peakWind = w
    if (rn > peakRain) peakRain = rn
    if (sn > peakSnow) peakSnow = sn
  }

  const peakLevel = SCORE_TO_LEVEL[maxRiskScore] || 'Low'
  const peakStyle = RISK_COLORS[peakLevel]

  return (
    <div className="pointer-events-auto w-full max-w-3xl rounded-2xl border border-white/15 bg-[#0b111e]/92 px-4 py-3 shadow-2xl backdrop-blur-xl">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onTogglePlay}
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-500 text-slate-950 transition hover:bg-teal-400"
            title={isPlaying ? 'Pause 48h forecast' : 'Play 48h forecast'}
          >
            {isPlaying ? (
              <Pause className="h-4 w-4" />
            ) : (
              <Play className="ml-0.5 h-4 w-4" />
            )}
          </button>
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
              <span>Regional 48h Forecast</span>
              <span className="rounded bg-teal-500/15 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-teal-300 ring-1 ring-teal-500/30">
                +{hourOffset}h
              </span>
              <span
                className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${peakStyle.bg} ${peakStyle.text} ${peakStyle.border}`}
              >
                Peak: {peakLevel}
              </span>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] tabular-nums text-slate-400">
              <span>{formattedTime}</span>
              <span className="text-slate-600">·</span>
              <span>Wind {peakWind.toFixed(1)} mph</span>
              <span>Rain {peakRain.toFixed(2)} in/hr</span>
              {peakSnow > 0 && <span>Snow {peakSnow.toFixed(2)} in/hr</span>}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1">
          {METRICS.map((m) => {
            const Icon = m.icon
            const active = metric === m.id
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onChangeMetric(m.id)}
                className={`flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium transition sm:px-2.5 ${
                  active
                    ? 'bg-white/10 text-white ring-1 ring-white/15'
                    : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{m.label}</span>
              </button>
            )
          })}

          <button
            type="button"
            onClick={onToggleHeatmap}
            className={`ml-1 flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
              showHeatmap
                ? 'border-teal-500/40 bg-teal-500/15 text-teal-300'
                : 'border-white/10 bg-white/5 text-slate-400'
            }`}
            title="Toggle WebGL heatmap overlay"
          >
            {showHeatmap ? (
              <Eye className="h-3.5 w-3.5" />
            ) : (
              <EyeOff className="h-3.5 w-3.5" />
            )}
            <span className="hidden sm:inline">Heatmap</span>
          </button>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <span className="w-7 font-mono text-[11px] text-slate-400">0h</span>
        <input
          type="range"
          min={0}
          max={48}
          step={1}
          value={hourOffset}
          onChange={(e) => onChangeHour(Number(e.target.value))}
          className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-800 accent-teal-400"
        />
        <span className="w-8 text-right font-mono text-[11px] text-slate-400">
          48h
        </span>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-emerald-500" /> Low
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-amber-400" /> Moderate
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-orange-500" /> High
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-red-500" /> Severe
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-fuchsia-500" /> No Travel
          </span>
        </div>
        <span>Mapbox WebGL · 0–48h Forecast</span>
      </div>
    </div>
  )
}
