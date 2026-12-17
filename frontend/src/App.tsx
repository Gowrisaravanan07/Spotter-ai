import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Truck,
  Navigation,
  Weight,
  CalendarClock,
  SlidersHorizontal,
  ArrowLeftRight,
  Loader2,
  Info,
  AlertCircle,
  X,
  Map as MapIcon,
  ListChecks,
} from 'lucide-react'
import { planRoutes } from './api/routingApi'
import { ForecastSlider } from './components/ForecastSlider'
import { LocationInput } from './components/LocationInput'
import { RouteMap } from './components/RouteMap'
import { RouteSummaryCard } from './components/RouteSummaryCard'
import { RouteTelemetryBar } from './components/RouteTelemetryBar'
import type {
  Checkpoint,
  HeatmapMetric,
  LocationSuggestion,
  RoutePlanResponse,
} from './types/routing'

function defaultDepartureLocal(): string {
  const now = new Date()
  now.setMinutes(0, 0, 0)
  now.setHours(now.getHours() + 1)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:00`
}

const DEMO_CORRIDORS = [
  {
    label: 'Chicago → Minneapolis',
    origin: { label: 'Chicago, Illinois, United States', lat: 41.8781, lon: -87.6298 },
    destination: { label: 'Minneapolis, Minnesota, United States', lat: 44.9778, lon: -93.265 },
  },
  {
    label: 'Munich → Milan',
    origin: { label: 'Munich, Bavaria, Germany', lat: 48.1351, lon: 11.582 },
    destination: { label: 'Milan, Lombardy, Italy', lat: 45.4642, lon: 9.19 },
  },
  {
    label: 'Mumbai → Bengaluru',
    origin: { label: 'Mumbai, Maharashtra, India', lat: 19.076, lon: 72.8777 },
    destination: { label: 'Bengaluru, Karnataka, India', lat: 12.9716, lon: 77.5946 },
  },
  {
    label: 'Tokyo → Osaka',
    origin: { label: 'Tokyo, Japan', lat: 35.6762, lon: 139.6503 },
    destination: { label: 'Osaka, Japan', lat: 34.6937, lon: 135.5023 },
  },
]

const LOAD_PRESETS = [
  { label: '24k', value: 24000 },
  { label: '35k', value: 35000 },
  { label: '45k', value: 45000 },
]

export function App() {
  const [originText, setOriginText] = useState(DEMO_CORRIDORS[0].origin.label)
  const [originLoc, setOriginLoc] = useState<LocationSuggestion | null>(
    DEMO_CORRIDORS[0].origin
  )
  const [destText, setDestText] = useState(DEMO_CORRIDORS[0].destination.label)
  const [destLoc, setDestLoc] = useState<LocationSuggestion | null>(
    DEMO_CORRIDORS[0].destination
  )
  const [departureLocal, setDepartureLocal] = useState(defaultDepartureLocal)
  const [loadWeight, setLoadWeight] = useState<number>(38000)
  const [intervalMiles, setIntervalMiles] = useState<10 | 25 | 50>(25)
  const [simulateStorm, setSimulateStorm] = useState<boolean>(false)

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<RoutePlanResponse | null>(null)
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null)
  const [focusedCheckpoint, setFocusedCheckpoint] = useState<Checkpoint | null>(null)

  // Heatmap state
  const [forecastHour, setForecastHour] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [heatmapMetric, setHeatmapMetric] = useState<HeatmapMetric>('risk')
  const [showHeatmap, setShowHeatmap] = useState(true)
  const [showRulesModal, setShowRulesModal] = useState(false)
  const [mobileTab, setMobileTab] = useState<'planner' | 'map'>('planner')
  const [pickMode, setPickMode] = useState<'origin' | 'destination' | null>(null)
  const initialRunRef = useRef(false)

  // Animate 0-48h slider when playing
  useEffect(() => {
    if (!isPlaying) return
    const timer = setInterval(() => {
      setForecastHour((prev) => (prev >= 48 ? 0 : prev + 1))
    }, 350)
    return () => clearInterval(timer)
  }, [isPlaying])

  const runPlan = useCallback(
    async (
      oLoc: LocationSuggestion | null,
      oText: string,
      dLoc: LocationSuggestion | null,
      dText: string,
      depLocal = departureLocal,
      weight = loadWeight,
      interval = intervalMiles,
      storm = simulateStorm
    ) => {
      if (!oText.trim() || !dText.trim()) {
        setError('Please enter both an origin and a destination.')
        return
      }
      setLoading(true)
      setError(null)
      setIsPlaying(false)
      setForecastHour(0)
      setFocusedCheckpoint(null)

      try {
        const isoDeparture = new Date(depLocal).toISOString()
        const data = await planRoutes({
          origin: oLoc
            ? { label: oLoc.label, lat: oLoc.lat, lon: oLoc.lon }
            : { query: oText },
          destination: dLoc
            ? { label: dLoc.label, lat: dLoc.lat, lon: dLoc.lon }
            : { query: dText },
          departure_time: isoDeparture,
          load_weight_lb: weight,
          sample_interval_miles: interval,
          simulate_storm: storm,
        })
        setResult(data)
        setOriginLoc(data.origin)
        setOriginText(data.origin.label)
        setDestLoc(data.destination)
        setDestText(data.destination.label)
        setSelectedRouteId(data.routes[0]?.route_id ?? null)
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to generate routes.')
      } finally {
        setLoading(false)
      }
    },
    [departureLocal, loadWeight, intervalMiles, simulateStorm]
  )

  // Auto-load initial corridor on mount for immediate visual readiness
  useEffect(() => {
    if (initialRunRef.current) return
    initialRunRef.current = true
    runPlan(
      DEMO_CORRIDORS[0].origin,
      DEMO_CORRIDORS[0].origin.label,
      DEMO_CORRIDORS[0].destination,
      DEMO_CORRIDORS[0].destination.label
    )
  }, [runPlan])

  const handleSwap = () => {
    setOriginText(destText)
    setOriginLoc(destLoc)
    setDestText(originText)
    setDestLoc(originLoc)
  }

  const handleMapPickLocation = (
    mode: 'origin' | 'destination',
    loc: LocationSuggestion
  ) => {
    setPickMode(null)
    if (mode === 'origin') {
      setOriginLoc(loc)
      setOriginText(loc.label)
      if (destLoc) {
        runPlan(loc, loc.label, destLoc, destText)
      }
    } else {
      setDestLoc(loc)
      setDestText(loc.label)
      if (originLoc) {
        runPlan(originLoc, originText, loc, loc.label)
      }
    }
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    runPlan(originLoc, originText, destLoc, destText)
  }

  const handlePreset = (corridor: (typeof DEMO_CORRIDORS)[number]) => {
    setOriginText(corridor.origin.label)
    setOriginLoc(corridor.origin)
    setDestText(corridor.destination.label)
    setDestLoc(corridor.destination)
    runPlan(
      corridor.origin,
      corridor.origin.label,
      corridor.destination,
      corridor.destination.label
    )
  }

  const selectedRoute =
    result?.routes.find((r) => r.route_id === selectedRouteId) ||
    result?.routes[0] ||
    null

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#070b14] text-slate-100">
      {/* Top Enterprise Command Bar */}
      <header className="flex shrink-0 items-center justify-between border-b border-white/10 bg-[#090d16] px-4 py-2.5">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-500/15 text-teal-400 ring-1 ring-teal-500/30">
            <Truck className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-base font-bold tracking-tight text-white">
                spotter
              </span>
              <span className="rounded-md bg-white/5 px-2 py-0.5 text-[11px] font-medium text-teal-300 ring-1 ring-white/10">
                Weather-Aware Dispatch
              </span>
            </div>
            <p className="hidden text-[11px] text-slate-400 sm:block">
              Global multi-route risk engine · Load-adjusted wind thresholds · 48h WebGL corridor heatmap
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="hidden items-center gap-1.5 lg:flex">
            <span className="text-[11px] text-slate-500">Examples:</span>
            {DEMO_CORRIDORS.slice(0, 3).map((c) => (
              <button
                key={c.label}
                type="button"
                onClick={() => handlePreset(c)}
                className="rounded-lg border border-white/10 bg-[#0d1422] px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:border-teal-500/40 hover:text-teal-300"
              >
                {c.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowRulesModal(true)}
            className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#0d1422] px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-white/20 hover:text-white"
          >
            <Info className="h-3.5 w-3.5 text-teal-400" />
            Risk & Load Rules
          </button>
        </div>
      </header>

      {/* Mobile View Switcher (< md) */}
      <div className="flex shrink-0 border-b border-white/10 bg-[#090d16] p-1.5 md:hidden">
        <button
          type="button"
          onClick={() => setMobileTab('planner')}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition ${
            mobileTab === 'planner'
              ? 'bg-teal-500 text-slate-950'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <ListChecks className="h-3.5 w-3.5" />
          Planner & Routes
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('map')}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition ${
            mobileTab === 'map'
              ? 'bg-teal-500 text-slate-950'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <MapIcon className="h-3.5 w-3.5" />
          Interactive Map
        </button>
      </div>

      {/* Main Dispatch Workspace */}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Left Control & Route Comparison Panel */}
        <aside
          className={`${
            mobileTab === 'planner' ? 'flex' : 'hidden'
          } min-h-0 w-full flex-1 flex-col border-b border-white/10 bg-[#090d16] md:flex md:w-[390px] md:flex-none md:border-b-0 md:border-r lg:w-[425px]`}
        >
          <form
            onSubmit={handleSubmit}
            className="space-y-3 border-b border-white/10 p-4"
          >
            <div className="relative space-y-2.5">
              <LocationInput
                label="Origin"
                placeholder="City, state, or address worldwide..."
                value={originText}
                selected={originLoc}
                accentColor="text-emerald-400"
                onChangeText={(txt) => {
                  setOriginText(txt)
                  setOriginLoc(null)
                }}
                onSelect={(loc) => {
                  setOriginLoc(loc)
                  setOriginText(loc.label)
                }}
              />

              <button
                type="button"
                onClick={handleSwap}
                title="Swap origin and destination"
                className="absolute right-2 top-[52px] z-10 flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-[#10192b] text-slate-300 shadow transition hover:border-teal-400 hover:text-teal-300"
              >
                <ArrowLeftRight className="h-3.5 w-3.5 rotate-90" />
              </button>

              <LocationInput
                label="Destination"
                placeholder="City, state, or address worldwide..."
                value={destText}
                selected={destLoc}
                accentColor="text-rose-400"
                onChangeText={(txt) => {
                  setDestText(txt)
                  setDestLoc(null)
                }}
                onSelect={(loc) => {
                  setDestLoc(loc)
                  setDestText(loc.label)
                }}
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 flex items-center gap-1 text-xs font-medium uppercase tracking-wider text-slate-400">
                  <CalendarClock className="h-3.5 w-3.5 text-teal-400" />
                  Departure
                </label>
                <input
                  type="datetime-local"
                  value={departureLocal}
                  onChange={(e) => setDepartureLocal(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-[#0d1422] px-2.5 py-2 text-xs text-slate-100 focus:border-teal-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 flex items-center justify-between text-xs font-medium uppercase tracking-wider text-slate-400">
                  <span className="flex items-center gap-1">
                    <Weight className="h-3.5 w-3.5 text-teal-400" />
                    Load (lb)
                  </span>
                  <span className="text-[10px] font-normal text-slate-400">
                    {loadWeight > 40000
                      ? '35+ mph → Severe'
                      : loadWeight > 30000
                        ? '45+ mph → No Travel'
                        : 'Standard'}
                  </span>
                </label>
                <input
                  type="number"
                  min={0}
                  max={120000}
                  step={1000}
                  value={loadWeight}
                  onChange={(e) => setLoadWeight(Number(e.target.value))}
                  className="w-full rounded-lg border border-white/10 bg-[#0d1422] px-2.5 py-2 text-xs tabular-nums text-slate-100 focus:border-teal-400 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <span className="mr-1 text-[11px] text-slate-500">Load:</span>
                {LOAD_PRESETS.map((p) => (
                  <button
                    key={p.value}
                    type="button"
                    onClick={() => setLoadWeight(p.value)}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                      loadWeight === p.value
                        ? 'bg-white/15 text-white'
                        : 'bg-[#0d1422] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                <SlidersHorizontal className="h-3.5 w-3.5 text-teal-400" />
                <div className="flex rounded-lg border border-white/10 bg-[#0d1422] p-0.5">
                  {([10, 25, 50] as const).map((miles) => (
                    <button
                      key={miles}
                      type="button"
                      onClick={() => setIntervalMiles(miles)}
                      className={`rounded-md px-2.5 py-0.5 text-[11px] font-semibold transition ${
                        intervalMiles === miles
                          ? 'bg-teal-500 text-slate-950'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {miles} mi
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-white/10 bg-[#0d1422] px-2.5 py-1.5 text-[11px]">
              <span className="text-slate-400">
                Weather Source:{' '}
                <strong className={simulateStorm ? 'text-amber-300' : 'text-emerald-300'}>
                  {simulateStorm ? 'Storm Stress-Test' : 'Live Open-Meteo'}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => setSimulateStorm((s) => !s)}
                className={`rounded-md px-2 py-0.5 font-semibold transition ${
                  simulateStorm
                    ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40'
                    : 'bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                {simulateStorm ? 'Switch to Live' : 'Simulate Storm'}
              </button>
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 p-2.5 text-xs text-red-300">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-500 py-2.5 text-sm font-semibold text-slate-950 shadow-lg shadow-teal-950/50 transition hover:bg-teal-400 disabled:opacity-60"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Analyzing Routes & 48h Weather...
                </>
              ) : (
                <>
                  <Navigation className="h-4 w-4" />
                  Evaluate Safest Route
                </>
              )}
            </button>
          </form>

          {/* Route Options List */}
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
            {!result && !loading && (
              <div className="rounded-xl border border-dashed border-white/10 bg-[#0b111e]/50 p-6 text-center">
                <Truck className="mx-auto h-8 w-8 text-slate-600" />
                <h2 className="mt-2 text-sm font-semibold text-slate-300">
                  Ready for Dispatch Analysis
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Enter any drivable origin & destination worldwide to compare 3 route options with ETA-aligned weather risk.
                </p>
              </div>
            )}

            {result && (
              <>
                <div className="flex items-center justify-between text-xs tabular-nums text-slate-400">
                  <span>
                    {result.routes.length} Route Options ·{' '}
                    {result.sample_interval_miles} mi intervals
                  </span>
                  <span>{result.load_weight_lb.toLocaleString()} lb</span>
                </div>
                {result.routes.map((route) => (
                  <RouteSummaryCard
                    key={route.route_id}
                    route={route}
                    selected={route.route_id === selectedRouteId}
                    onSelect={() => setSelectedRouteId(route.route_id)}
                    onFocusCheckpoint={(cp) => setFocusedCheckpoint(cp)}
                  />
                ))}
              </>
            )}
          </div>
        </aside>

        {/* Right Area: Full-Bleed Mapbox Canvas + Floating HUDs */}
        <main
          className={`${
            mobileTab === 'map' ? 'flex' : 'hidden'
          } relative min-h-0 flex-1 bg-[#070b14] md:flex`}
        >
          <RouteMap
            origin={result?.origin ?? originLoc}
            destination={result?.destination ?? destLoc}
            routes={result?.routes ?? []}
            selectedRouteId={selectedRouteId}
            onSelectRoute={setSelectedRouteId}
            focusedCheckpoint={focusedCheckpoint}
            heatmap={result?.heatmap ?? null}
            forecastHour={forecastHour}
            heatmapMetric={heatmapMetric}
            showHeatmap={showHeatmap}
            pickMode={pickMode}
            onChangePickMode={setPickMode}
            onMapPickLocation={handleMapPickLocation}
          />

          {selectedRoute && result && (
            <div className="pointer-events-none absolute inset-x-0 top-14 z-10 flex justify-center px-3 2xl:top-3">
              <RouteTelemetryBar
                route={selectedRoute}
                loadWeightLb={result.load_weight_lb}
              />
            </div>
          )}

          {result && (
            <div className="pointer-events-none absolute inset-x-0 bottom-4 z-10 flex justify-center px-4">
              <ForecastSlider
                heatmap={result.heatmap}
                hourOffset={forecastHour}
                onChangeHour={(h) => {
                  setIsPlaying(false)
                  setForecastHour(h)
                }}
                isPlaying={isPlaying}
                onTogglePlay={() => setIsPlaying((p) => !p)}
                metric={heatmapMetric}
                onChangeMetric={setHeatmapMetric}
                showHeatmap={showHeatmap}
                onToggleHeatmap={() => setShowHeatmap((s) => !s)}
              />
            </div>
          )}
        </main>
      </div>

      {/* Risk & Load Rules Modal */}
      {showRulesModal && (
        <div
          onClick={() => setShowRulesModal(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl rounded-2xl border border-white/15 bg-[#0b111e] p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h2 className="text-base font-bold text-white">
                Weather Risk & Load Rules
              </h2>
              <button
                type="button"
                onClick={() => setShowRulesModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 text-slate-400">
                  <tr>
                    <th className="py-2 pr-3">Condition</th>
                    <th className="py-2 pr-3 text-emerald-300">Low</th>
                    <th className="py-2 pr-3 text-amber-300">Moderate</th>
                    <th className="py-2 pr-3 text-orange-300">High</th>
                    <th className="py-2 pr-3 text-red-300">Severe</th>
                    <th className="py-2 text-fuchsia-300">No Travel</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-slate-200">
                  <tr>
                    <td className="py-2 pr-3 font-semibold">Wind</td>
                    <td className="py-2 pr-3">&lt;25 mph</td>
                    <td className="py-2 pr-3">25–34</td>
                    <td className="py-2 pr-3">35–44</td>
                    <td className="py-2 pr-3">45–54</td>
                    <td className="py-2">≥55 mph</td>
                  </tr>
                  <tr>
                    <td className="py-2 pr-3 font-semibold">Rain</td>
                    <td className="py-2 pr-3">&lt;0.10 in/hr</td>
                    <td className="py-2 pr-3">0.10–0.25</td>
                    <td className="py-2 pr-3">0.25–0.50</td>
                    <td className="py-2 pr-3">0.50–1.00</td>
                    <td className="py-2">&gt;1.00</td>
                  </tr>
                  <tr>
                    <td className="py-2 pr-3 font-semibold">Snow</td>
                    <td className="py-2 pr-3">&lt;0.5 in/hr</td>
                    <td className="py-2 pr-3">0.5–1.0</td>
                    <td className="py-2 pr-3">1.0–2.0</td>
                    <td className="py-2 pr-3">2.0–3.0</td>
                    <td className="py-2">&gt;3.0</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="mt-4 space-y-1.5 rounded-xl border border-white/10 bg-[#070b14] p-3 text-xs text-slate-300">
              <div className="font-semibold text-teal-300">Load Weight Escalations</div>
              <ul className="list-inside list-disc space-y-1 text-slate-400">
                <li>
                  Wind ≥55 mph → <strong className="text-fuchsia-300">No Travel</strong> for any load
                </li>
                <li>
                  Wind 45–54 mph + Load &gt;30,000 lb →{' '}
                  <strong className="text-fuchsia-300">No Travel</strong>
                </li>
                <li>
                  Wind 35–44 mph + Load &gt;40,000 lb →{' '}
                  <strong className="text-red-300">Severe</strong>
                </li>
              </ul>
              <div className="pt-2 font-semibold text-teal-300">
                Route Recommendation Priority
              </div>
              <div className="text-slate-400">
                1. Fewest Severe miles → 2. Fewest High miles → 3. Lowest average risk → 4. Shortest travel time
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default App
