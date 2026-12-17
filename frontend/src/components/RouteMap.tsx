import { useCallback, useEffect, useRef, useState } from 'react'
import mapboxgl from 'mapbox-gl'
import type * as GeoJSON from 'geojson'
import { Layers, Plus, Minus, Compass, Maximize2, Crosshair } from 'lucide-react'
import type {
  Checkpoint,
  HeatmapData,
  HeatmapMetric,
  LocationSuggestion,
  RouteOption,
} from '../types/routing'
import { RISK_COLORS, formatEta } from '../utils/riskStyles'

const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN || ''

type MapStyleId = 'navigation-night' | 'dark' | 'satellite'

const MAP_STYLES: { id: MapStyleId; label: string; url: string }[] = [
  {
    id: 'navigation-night',
    label: 'Nav Night',
    url: 'mapbox://styles/mapbox/navigation-night-v1',
  },
  {
    id: 'dark',
    label: 'Dark',
    url: 'mapbox://styles/mapbox/dark-v11',
  },
  {
    id: 'satellite',
    label: 'Satellite',
    url: 'mapbox://styles/mapbox/satellite-streets-v12',
  },
]

const OSM_FALLBACK_STYLE: mapboxgl.StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '&copy; OpenStreetMap contributors',
    },
  },
  layers: [
    {
      id: 'osm-tiles',
      type: 'raster',
      source: 'osm',
      paint: {
        'raster-brightness-max': 0.55,
        'raster-saturation': -0.45,
        'raster-contrast': 0.2,
      },
    },
  ],
}

interface RouteMapProps {
  origin: LocationSuggestion | null
  destination: LocationSuggestion | null
  routes: RouteOption[]
  selectedRouteId: string | null
  onSelectRoute: (routeId: string) => void
  focusedCheckpoint: Checkpoint | null
  heatmap: HeatmapData | null
  forecastHour: number
  heatmapMetric: HeatmapMetric
  showHeatmap: boolean
  pickMode: 'origin' | 'destination' | null
  onChangePickMode: (mode: 'origin' | 'destination' | null) => void
  onMapPickLocation: (mode: 'origin' | 'destination', loc: LocationSuggestion) => void
}

function normalizeHeatmapWeight(value: number, metric: HeatmapMetric): number {
  if (metric === 'risk') {
    if (value >= 5) return 1.0
    if (value >= 4) return 0.86
    if (value >= 3) return 0.66
    if (value >= 2) return 0.44
    return 0.16
  }
  if (metric === 'wind') {
    if (value >= 55) return 1.0
    if (value >= 45) return 0.86
    if (value >= 35) return 0.66
    if (value >= 25) return 0.44
    return Math.max(0.08, (value / 25) * 0.22)
  }
  if (metric === 'rain') {
    if (value > 1.0) return 1.0
    if (value >= 0.5) return 0.86
    if (value >= 0.25) return 0.66
    if (value >= 0.1) return 0.44
    return value > 0.01 ? 0.16 : 0.0
  }
  // snow
  if (value > 3.0) return 1.0
  if (value >= 2.0) return 0.86
  if (value >= 1.0) return 0.66
  if (value >= 0.5) return 0.44
  return value > 0.02 ? 0.16 : 0.0
}

function buildHeatmapGeoJson(
  heatmap: HeatmapData | null,
  hourIndex: number,
  metric: HeatmapMetric
): GeoJSON.FeatureCollection {
  if (!heatmap || !heatmap.points.length) {
    return { type: 'FeatureCollection', features: [] }
  }
  const hIdx = Math.max(0, Math.min(48, hourIndex))
  const features: GeoJSON.Feature[] = []
  for (const pt of heatmap.points) {
    const val = pt[metric]?.[hIdx] ?? 0
    const weight = normalizeHeatmapWeight(val, metric)
    if (weight <= 0) continue
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [pt.lon, pt.lat] },
      properties: { weight, value: val },
    })
  }
  return { type: 'FeatureCollection', features }
}

function buildRoutesGeoJson(
  routes: RouteOption[],
  selectedRouteId: string | null
) {
  const unselectedFeatures: GeoJSON.Feature[] = []
  const selectedFeatures: GeoJSON.Feature[] = []
  const riskSegmentFeatures: GeoJSON.Feature[] = []
  const checkpointFeatures: GeoJSON.Feature[] = []

  const selected =
    routes.find((r) => r.route_id === selectedRouteId) || routes[0] || null

  for (const route of routes) {
    if (selected && route.route_id === selected.route_id) {
      selectedFeatures.push({
        type: 'Feature',
        geometry: route.geometry,
        properties: { route_id: route.route_id, name: route.name },
      })
    } else {
      unselectedFeatures.push({
        type: 'Feature',
        geometry: route.geometry,
        properties: {
          route_id: route.route_id,
          name: route.name,
          distance_miles: route.distance_miles,
        },
      })
    }
  }

  if (selected) {
    const cps = selected.checkpoints
    for (let i = 0; i < cps.length - 1; i++) {
      const c1 = cps[i]
      const c2 = cps[i + 1]
      const worseScore = Math.max(c1.risk_score, c2.risk_score)
      const worseLevel =
        c1.risk_score >= c2.risk_score ? c1.risk_level : c2.risk_level
      if (worseScore > 1) {
        riskSegmentFeatures.push({
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: [
              [c1.lon, c1.lat],
              [c2.lon, c2.lat],
            ],
          },
          properties: {
            color: RISK_COLORS[worseLevel].hex,
            risk_level: worseLevel,
          },
        })
      }
    }

    for (const cp of cps) {
      checkpointFeatures.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [cp.lon, cp.lat] },
        properties: {
          index: cp.index,
          distance_miles: cp.distance_miles,
          eta_iso: cp.eta_iso,
          risk_level: cp.risk_level,
          risk_score: cp.risk_score,
          color: RISK_COLORS[cp.risk_level].hex,
          wind_mph: cp.weather.wind_mph,
          gust_mph: cp.weather.gust_mph,
          rain_in_hr: cp.weather.rain_in_hr,
          snow_in_hr: cp.weather.snow_in_hr,
          temp_f: cp.weather.temp_f,
          load_adjusted: cp.load_adjusted,
          reasons: JSON.stringify(cp.reasons),
        },
      })
    }
  }

  return {
    unselected: { type: 'FeatureCollection', features: unselectedFeatures } as GeoJSON.FeatureCollection,
    selected: { type: 'FeatureCollection', features: selectedFeatures } as GeoJSON.FeatureCollection,
    riskSegments: { type: 'FeatureCollection', features: riskSegmentFeatures } as GeoJSON.FeatureCollection,
    checkpoints: { type: 'FeatureCollection', features: checkpointFeatures } as GeoJSON.FeatureCollection,
  }
}

export function RouteMap({
  origin,
  destination,
  routes,
  selectedRouteId,
  onSelectRoute,
  focusedCheckpoint,
  heatmap,
  forecastHour,
  heatmapMetric,
  showHeatmap,
  pickMode,
  onChangePickMode,
  onMapPickLocation,
}: RouteMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<mapboxgl.Map | null>(null)
  const popupRef = useRef<mapboxgl.Popup | null>(null)
  const originMarkerRef = useRef<mapboxgl.Marker | null>(null)
  const destMarkerRef = useRef<mapboxgl.Marker | null>(null)
  const lastFittedKeyRef = useRef<string>('')
  const styleReadyRef = useRef(false)
  const [mapStyle, setMapStyle] = useState<MapStyleId>('navigation-night')
  const [styleLoadedCount, setStyleLoadedCount] = useState(0)

  // Keep latest props in refs for Mapbox event callbacks
  const latestPropsRef = useRef({
    routes,
    selectedRouteId,
    onSelectRoute,
    heatmap,
    forecastHour,
    heatmapMetric,
    showHeatmap,
    pickMode,
    onMapPickLocation,
  })
  latestPropsRef.current = {
    routes,
    selectedRouteId,
    onSelectRoute,
    heatmap,
    forecastHour,
    heatmapMetric,
    showHeatmap,
    pickMode,
    onMapPickLocation,
  }

  const syncHeatmapLayer = useCallback((map: mapboxgl.Map) => {
    const { heatmap: hm, forecastHour: fh, heatmapMetric: met, showHeatmap: showHm } =
      latestPropsRef.current
    const hmData = buildHeatmapGeoJson(hm, fh, met)

    if (!map.getSource('weather-heatmap')) {
      map.addSource('weather-heatmap', { type: 'geojson', data: hmData })
      map.addLayer({
        id: 'weather-heatmap-layer',
        type: 'heatmap',
        source: 'weather-heatmap',
        layout: { visibility: showHm ? 'visible' : 'none' },
        paint: {
          'heatmap-weight': ['get', 'weight'],
          'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 2, 1.8, 9, 2.5],
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 2, 32, 6, 52, 10, 74],
          'heatmap-opacity': 0.76,
          'heatmap-color': [
            'interpolate',
            ['linear'],
            ['heatmap-density'],
            0,
            'rgba(0, 0, 0, 0)',
            0.14,
            'rgba(16, 185, 129, 0.42)',
            0.36,
            'rgba(245, 158, 11, 0.68)',
            0.58,
            'rgba(249, 115, 22, 0.80)',
            0.78,
            'rgba(239, 68, 68, 0.88)',
            0.96,
            'rgba(217, 70, 239, 0.95)',
          ],
        },
      })
    } else {
      ;(map.getSource('weather-heatmap') as mapboxgl.GeoJSONSource).setData(hmData)
      map.setLayoutProperty(
        'weather-heatmap-layer',
        'visibility',
        showHm ? 'visible' : 'none'
      )
    }
  }, [])

  const syncRouteLayers = useCallback((map: mapboxgl.Map) => {
    const { routes: rts, selectedRouteId: selId } = latestPropsRef.current
    const routeData = buildRoutesGeoJson(rts, selId)

    if (!map.getSource('unselected-routes')) {
      map.addSource('unselected-routes', { type: 'geojson', data: routeData.unselected })
      map.addLayer({
        id: 'unselected-routes-layer',
        type: 'line',
        source: 'unselected-routes',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#64748b',
          'line-width': 3.5,
          'line-opacity': 0.65,
          'line-dasharray': [2, 1.5],
        },
      })
    } else {
      ;(map.getSource('unselected-routes') as mapboxgl.GeoJSONSource).setData(
        routeData.unselected
      )
    }

    if (!map.getSource('selected-route')) {
      map.addSource('selected-route', { type: 'geojson', data: routeData.selected })
      map.addLayer({
        id: 'selected-route-casing',
        type: 'line',
        source: 'selected-route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#020617',
          'line-width': 8,
          'line-opacity': 0.85,
        },
      })
      map.addLayer({
        id: 'selected-route-layer',
        type: 'line',
        source: 'selected-route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#2dd4bf',
          'line-width': 4.5,
          'line-opacity': 0.95,
        },
      })
    } else {
      ;(map.getSource('selected-route') as mapboxgl.GeoJSONSource).setData(
        routeData.selected
      )
    }

    if (!map.getSource('risk-segments')) {
      map.addSource('risk-segments', { type: 'geojson', data: routeData.riskSegments })
      map.addLayer({
        id: 'risk-segments-layer',
        type: 'line',
        source: 'risk-segments',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': 5.5,
          'line-opacity': 0.95,
        },
      })
    } else {
      ;(map.getSource('risk-segments') as mapboxgl.GeoJSONSource).setData(
        routeData.riskSegments
      )
    }

    if (!map.getSource('checkpoints')) {
      map.addSource('checkpoints', { type: 'geojson', data: routeData.checkpoints })
      map.addLayer({
        id: 'checkpoints-layer',
        type: 'circle',
        source: 'checkpoints',
        paint: {
          'circle-radius': [
            'case',
            ['>=', ['get', 'risk_score'], 3],
            7,
            5,
          ],
          'circle-color': ['get', 'color'],
          'circle-stroke-color': '#090d16',
          'circle-stroke-width': 2,
          'circle-opacity': 0.96,
        },
      })
    } else {
      ;(map.getSource('checkpoints') as mapboxgl.GeoJSONSource).setData(
        routeData.checkpoints
      )
    }
  }, [])

  // Initialize Mapbox GL instance
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return

    mapboxgl.accessToken = MAPBOX_TOKEN
    const initialStyle: string | mapboxgl.StyleSpecification = MAPBOX_TOKEN
      ? MAP_STYLES[0].url
      : OSM_FALLBACK_STYLE

    const map = new mapboxgl.Map({
      container: containerRef.current,
      style: initialStyle,
      center: [-90.5, 43.2],
      zoom: 4,
      projection: 'mercator',
      attributionControl: true,
      scrollZoom: true,
      touchZoomRotate: true,
      doubleClickZoom: true,
      dragPan: true,
    })

    let fellBackToOsm = !MAPBOX_TOKEN
    map.on('error', (err) => {
      const status = (err?.error as { status?: number } | undefined)?.status
      if (!fellBackToOsm && (status === 401 || status === 403 || !styleReadyRef.current)) {
        fellBackToOsm = true
        styleReadyRef.current = false
        map.setStyle(OSM_FALLBACK_STYLE)
      }
    })

    map.addControl(new mapboxgl.ScaleControl({ unit: 'imperial' }), 'bottom-left')

    map.on('style.load', () => {
      styleReadyRef.current = true
      syncHeatmapLayer(map)
      syncRouteLayers(map)
      setStyleLoadedCount((c) => c + 1)
    })

    // Click anywhere on map when pickMode is active
    map.on('click', (e) => {
      const mode = latestPropsRef.current.pickMode
      if (!mode) return
      const lat = Number(e.lngLat.lat.toFixed(4))
      const lon = Number(e.lngLat.lng.toFixed(4))
      latestPropsRef.current.onMapPickLocation(mode, {
        label: `${lat}, ${lon}`,
        lat,
        lon,
      })
    })

    // Click unselected route to switch
    map.on('click', 'unselected-routes-layer', (e) => {
      const feat = e.features?.[0] as GeoJSON.Feature | undefined
      const routeId = feat?.properties?.route_id
      if (routeId) {
        latestPropsRef.current.onSelectRoute(String(routeId))
      }
    })
    map.on('mouseenter', 'unselected-routes-layer', () => {
      map.getCanvas().style.cursor = 'pointer'
    })
    map.on('mouseleave', 'unselected-routes-layer', () => {
      map.getCanvas().style.cursor = ''
    })

    // Checkpoint popup on click
    map.on('click', 'checkpoints-layer', (e) => {
      const feat = e.features?.[0] as GeoJSON.Feature | undefined
      if (!feat || feat.geometry.type !== 'Point') return
      const p = feat.properties || {}
      const coords = feat.geometry.coordinates as [number, number]
      const reasons: string[] = p.reasons ? JSON.parse(p.reasons) : []
      const riskLevel = String(p.risk_level || 'Low') as keyof typeof RISK_COLORS
      const color = RISK_COLORS[riskLevel]?.hex || '#10b981'

      const reasonsHtml =
        reasons.length > 0
          ? `<div style="margin-top:8px;padding-top:8px;border-top:1px solid rgba(148,163,184,0.2);font-size:11px;color:#fca5a5;line-height:1.4;">${reasons.join('<br/>')}</div>`
          : `<div style="margin-top:8px;padding-top:8px;border-top:1px solid rgba(148,163,184,0.2);font-size:11px;color:#6ee7b7;">Clear road weather conditions</div>`

      const loadBadge = p.load_adjusted
        ? `<span style="margin-left:6px;padding:1px 6px;border-radius:999px;background:rgba(249,115,22,0.2);border:1px solid rgba(249,115,22,0.4);color:#fdba74;font-size:10px;font-weight:600;">Load Rule</span>`
        : ''

      popupRef.current?.remove()
      popupRef.current = new mapboxgl.Popup({ offset: 12, maxWidth: '280px' })
        .setLngLat(coords)
        .setHTML(
          `<div style="min-width:220px;font-family:system-ui,-apple-system,sans-serif;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;">
              <strong style="font-size:13px;color:#f8fafc;">Mile ${p.distance_miles}</strong>
              <span style="padding:2px 8px;border-radius:999px;background:${color};color:#020617;font-size:11px;font-weight:700;">${riskLevel}</span>
            </div>
            <div style="font-size:11px;color:#94a3b8;margin-bottom:8px;">ETA: ${formatEta(String(p.eta_iso))}${loadBadge}</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:5px;font-size:11px;color:#cbd5e1;">
              <div>Wind: <strong style="color:#fff;">${p.wind_mph} mph</strong></div>
              <div>Temp: <strong style="color:#fff;">${p.temp_f}°F</strong></div>
              <div>Rain: <strong style="color:#fff;">${p.rain_in_hr} in/hr</strong></div>
              <div>Snow: <strong style="color:#fff;">${p.snow_in_hr} in/hr</strong></div>
            </div>
            ${reasonsHtml}
          </div>`
        )
        .addTo(map)
    })
    map.on('mouseenter', 'checkpoints-layer', () => {
      map.getCanvas().style.cursor = 'pointer'
    })
    map.on('mouseleave', 'checkpoints-layer', () => {
      map.getCanvas().style.cursor = ''
    })

    mapRef.current = map
    const observer = new ResizeObserver(() => {
      map.resize()
    })
    observer.observe(containerRef.current)

    return () => {
      observer.disconnect()
      popupRef.current?.remove()
      originMarkerRef.current?.remove()
      destMarkerRef.current?.remove()
      map.remove()
      mapRef.current = null
    }
  }, [syncHeatmapLayer, syncRouteLayers])

  // Update crosshair cursor when picking origin/destination on map
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    map.getCanvas().style.cursor = pickMode ? 'crosshair' : ''
  }, [pickMode])

  // Switch Mapbox style
  const handleStyleChange = (styleId: MapStyleId) => {
    setMapStyle(styleId)
    const target = MAP_STYLES.find((s) => s.id === styleId)
    if (target && mapRef.current) {
      styleReadyRef.current = false
      mapRef.current.setStyle(target.url)
    }
  }

  // Sync routes only when route data/selection changes
  useEffect(() => {
    const map = mapRef.current
    if (!map || !styleReadyRef.current) return
    syncRouteLayers(map)
  }, [routes, selectedRouteId, styleLoadedCount, syncRouteLayers])

  // Sync WebGL heatmap at 60 FPS when slider or metric changes
  useEffect(() => {
    const map = mapRef.current
    if (!map || !styleReadyRef.current) return
    syncHeatmapLayer(map)
  }, [heatmap, forecastHour, heatmapMetric, showHeatmap, styleLoadedCount, syncHeatmapLayer])

  // Sync Origin & Destination markers + fitBounds
  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    originMarkerRef.current?.remove()
    destMarkerRef.current?.remove()

    if (origin) {
      const el = document.createElement('div')
      el.className =
        'h-4 w-4 rounded-full border-2 border-white bg-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.9)]'
      originMarkerRef.current = new mapboxgl.Marker({ element: el })
        .setLngLat([origin.lon, origin.lat])
        .setPopup(
          new mapboxgl.Popup({ offset: 12 }).setHTML(
            `<div style="font-size:12px;"><strong>Origin</strong><br/>${origin.label}</div>`
          )
        )
        .addTo(map)
    }

    if (destination) {
      const el = document.createElement('div')
      el.className =
        'h-4 w-4 rounded-full border-2 border-white bg-rose-500 shadow-[0_0_12px_rgba(244,63,94,0.9)]'
      destMarkerRef.current = new mapboxgl.Marker({ element: el })
        .setLngLat([destination.lon, destination.lat])
        .setPopup(
          new mapboxgl.Popup({ offset: 12 }).setHTML(
            `<div style="font-size:12px;"><strong>Destination</strong><br/>${destination.label}</div>`
          )
        )
        .addTo(map)
    }

    const fitKey = `${origin?.lat},${origin?.lon}->${destination?.lat},${destination?.lon}:${routes.length}`
    if (routes.length > 0 && lastFittedKeyRef.current !== fitKey) {
      lastFittedKeyRef.current = fitKey
      const bounds = new mapboxgl.LngLatBounds()
      for (const route of routes) {
        for (const [lon, lat] of route.geometry.coordinates) {
          bounds.extend([lon, lat])
        }
      }
      if (!bounds.isEmpty()) {
        map.fitBounds(bounds, {
          padding: { top: 70, bottom: 140, left: 60, right: 60 },
          maxZoom: 11,
          duration: 800,
        })
      }
    }
  }, [origin, destination, routes])

  // Fly to focused checkpoint when clicked in sidebar table
  useEffect(() => {
    const map = mapRef.current
    if (!map || !focusedCheckpoint) return
    map.easeTo({
      center: [focusedCheckpoint.lon, focusedCheckpoint.lat],
      zoom: Math.max(map.getZoom(), 7.5),
      duration: 600,
    })
  }, [focusedCheckpoint])

  const fitRouteBounds = useCallback(() => {
    const map = mapRef.current
    if (!map || !routes.length) return
    const bounds = new mapboxgl.LngLatBounds()
    for (const route of routes) {
      for (const [lon, lat] of route.geometry.coordinates) {
        bounds.extend([lon, lat])
      }
    }
    if (!bounds.isEmpty()) {
      map.fitBounds(bounds, {
        padding: { top: 75, bottom: 145, left: 45, right: 65 },
        maxZoom: 11,
        duration: 700,
      })
    }
  }, [routes])

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />

      {/* Mapbox Style Switcher & Global Pin Picker (Top-Left) */}
      <div className="absolute left-3 top-3 z-10 flex flex-wrap items-center gap-1.5">
        <div className="flex items-center gap-1 rounded-xl border border-white/15 bg-[#0b111e]/92 p-1 shadow-xl backdrop-blur-md">
          <Layers className="ml-1.5 mr-0.5 h-3.5 w-3.5 text-slate-400" />
          {MAP_STYLES.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => handleStyleChange(st.id)}
              className={`rounded-lg px-2 py-1 text-[11px] font-medium transition sm:px-2.5 ${
                mapStyle === st.id
                  ? 'bg-teal-500/20 text-teal-300 ring-1 ring-teal-500/40'
                  : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
              }`}
            >
              {st.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 rounded-xl border border-white/15 bg-[#0b111e]/92 p-1 shadow-xl backdrop-blur-md">
          <button
            type="button"
            onClick={() => onChangePickMode(pickMode === 'origin' ? null : 'origin')}
            className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
              pickMode === 'origin'
                ? 'bg-emerald-500 text-slate-950'
                : 'text-slate-300 hover:bg-white/5'
            }`}
            title="Click anywhere on the map to set Origin"
          >
            <Crosshair className="h-3 w-3" />
            Pin Origin
          </button>
          <button
            type="button"
            onClick={() =>
              onChangePickMode(pickMode === 'destination' ? null : 'destination')
            }
            className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
              pickMode === 'destination'
                ? 'bg-rose-500 text-white'
                : 'text-slate-300 hover:bg-white/5'
            }`}
            title="Click anywhere on the map to set Destination"
          >
            <Crosshair className="h-3 w-3" />
            Pin Dest
          </button>
        </div>
      </div>

      {/* Touch-Friendly Zoom & Navigation Controls (Top-Right) */}
      <div className="absolute right-3 top-3 z-10 flex flex-col gap-1.5">
        <div className="flex flex-col overflow-hidden rounded-xl border border-white/15 bg-[#0b111e]/92 shadow-xl backdrop-blur-md">
          <button
            type="button"
            onClick={() => mapRef.current?.zoomIn({ duration: 250 })}
            title="Zoom in"
            aria-label="Zoom in"
            className="flex h-9 w-9 items-center justify-center text-slate-200 transition hover:bg-white/10 active:bg-white/20"
          >
            <Plus className="h-4 w-4" />
          </button>
          <div className="h-px bg-white/10" />
          <button
            type="button"
            onClick={() => mapRef.current?.zoomOut({ duration: 250 })}
            title="Zoom out"
            aria-label="Zoom out"
            className="flex h-9 w-9 items-center justify-center text-slate-200 transition hover:bg-white/10 active:bg-white/20"
          >
            <Minus className="h-4 w-4" />
          </button>
          <div className="h-px bg-white/10" />
          <button
            type="button"
            onClick={() => mapRef.current?.resetNorthPitch({ duration: 350 })}
            title="Reset north & pitch"
            aria-label="Reset north"
            className="flex h-9 w-9 items-center justify-center text-slate-300 transition hover:bg-white/10 active:bg-white/20"
          >
            <Compass className="h-4 w-4" />
          </button>
        </div>

        {routes.length > 0 && (
          <button
            type="button"
            onClick={fitRouteBounds}
            title="Fit entire route in view"
            aria-label="Fit route"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-[#0b111e]/92 text-teal-300 shadow-xl backdrop-blur-md transition hover:bg-teal-500/20 active:scale-95"
          >
            <Maximize2 className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  )
}
