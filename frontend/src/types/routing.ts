export type RiskLevel = 'Low' | 'Moderate' | 'High' | 'Severe' | 'No Travel'

export type HeatmapMetric = 'risk' | 'wind' | 'rain' | 'snow'

export interface LocationSuggestion {
  label: string
  lat: number
  lon: number
  state?: string
  country?: string
}

export interface CheckpointWeather {
  wind_mph: number
  gust_mph: number
  rain_in_hr: number
  snow_in_hr: number
  temp_f: number
  weather_code: number
}

export interface Checkpoint {
  index: number
  lat: number
  lon: number
  distance_miles: number
  segment_miles: number
  elapsed_minutes: number
  eta_iso: string
  weather: CheckpointWeather
  risk_level: RiskLevel
  risk_score: number
  wind_risk: RiskLevel
  rain_risk: RiskLevel
  snow_risk: RiskLevel
  dominant_factor: string
  load_adjusted: boolean
  reasons: string[]
}

export interface RiskSummary {
  no_travel_miles: number
  severe_miles: number
  high_miles: number
  moderate_miles: number
  low_miles: number
  average_risk: number
  max_risk: RiskLevel
  has_no_travel: boolean
  load_adjusted_checkpoints: number
}

export interface RouteOption {
  route_id: string
  name: string
  distance_miles: number
  duration_seconds: number
  duration_minutes: number
  geometry: {
    type: 'LineString'
    coordinates: [number, number][] // [lon, lat]
  }
  checkpoints: Checkpoint[]
  risk_summary: RiskSummary
  rank: number
  is_recommended: boolean
  recommendation_reason?: string
}

export interface HeatmapPoint {
  lat: number
  lon: number
  wind: number[]
  rain: number[]
  snow: number[]
  risk: number[]
}

export interface HeatmapData {
  hours: number[]
  base_time_iso: string
  points: HeatmapPoint[]
}

export interface RoutePlanResponse {
  origin: LocationSuggestion
  destination: LocationSuggestion
  departure_time: string
  load_weight_lb: number
  sample_interval_miles: 10 | 25 | 50
  routes: RouteOption[]
  heatmap: HeatmapData
}

export interface RoutePlanRequest {
  origin: { query?: string; label?: string; lat?: number; lon?: number }
  destination: { query?: string; label?: string; lat?: number; lon?: number }
  departure_time: string
  load_weight_lb: number
  sample_interval_miles: 10 | 25 | 50
  simulate_storm?: boolean
}
