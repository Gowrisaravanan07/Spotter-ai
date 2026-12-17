import type {
  LocationSuggestion,
  RoutePlanRequest,
  RoutePlanResponse,
} from '../types/routing'

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')

export async function searchLocations(query: string): Promise<LocationSuggestion[]> {
  if (query.trim().length < 2) return []
  const res = await fetch(
    `${API_BASE}/api/geocode/?q=${encodeURIComponent(query.trim())}`
  )
  if (!res.ok) return []
  const data = await res.json()
  return data.results || []
}

export async function planRoutes(
  payload: RoutePlanRequest
): Promise<RoutePlanResponse> {
  const res = await fetch(`${API_BASE}/api/plan-route/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const data = await res.json()
  if (!res.ok) {
    throw new Error(data.error || 'Failed to plan weather-aware routes')
  }
  return data
}
