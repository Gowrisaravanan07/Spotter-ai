"""Driving route generation (3 alternatives) and checkpoint sampling using OSRM."""

from __future__ import annotations

import hashlib
import logging
import math
from datetime import datetime, timedelta
from typing import Any

import requests
from django.core.cache import cache

from .http_client import HTTP_SESSION, get_mapbox_token

logger = logging.getLogger(__name__)

MAPBOX_DIRECTIONS_URL = "https://api.mapbox.com/directions/v5/mapbox/driving"
OSRM_BASE_URL = "https://router.project-osrm.org/route/v1/driving"
METERS_PER_MILE = 1609.344
EARTH_RADIUS_MILES = 3958.7613


def haversine_miles(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Great-circle distance between two (lat, lon) points in statute miles."""
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlam = math.radians(lon2 - lon1)
    a = (
        math.sin(dphi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(dlam / 2.0) ** 2
    )
    return 2.0 * EARTH_RADIUS_MILES * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))


def _offset_midpoint(
    origin_lat: float,
    origin_lon: float,
    dest_lat: float,
    dest_lon: float,
    fraction_offset: float,
) -> tuple[float, float]:
    """Compute a perpendicular offset waypoint from the route midpoint."""
    mid_lat = (origin_lat + dest_lat) / 2.0
    mid_lon = (origin_lon + dest_lon) / 2.0
    cos_lat = max(0.2, math.cos(math.radians(mid_lat)))
    dx = (dest_lon - origin_lon) * cos_lat
    dy = dest_lat - origin_lat
    # Perpendicular vector (-dy, dx)
    wp_lat = mid_lat + (-dx) * fraction_offset
    wp_lon = mid_lon + (dy / cos_lat) * fraction_offset
    return wp_lat, wp_lon


def _fetch_directions(coords: list[tuple[float, float]], alternatives: int = 3) -> list[dict[str, Any]]:
    """Fetch driving routes via Mapbox Directions API (primary) with OSRM fallback."""
    coord_str = ";".join(f"{lon:.6f},{lat:.6f}" for lat, lon in coords)
    token = get_mapbox_token()

    if token:
        try:
            url = f"{MAPBOX_DIRECTIONS_URL}/{coord_str}"
            params = {
                "alternatives": "true" if len(coords) == 2 else "false",
                "overview": "full",
                "geometries": "geojson",
                "steps": "true",
                "access_token": token,
            }
            resp = HTTP_SESSION.get(url, params=params, timeout=20)
            data = resp.json()
            code = data.get("code")
            if code == "Ok" and data.get("routes"):
                return data["routes"]
            if code in ("NoRoute", "NoSegment"):
                raise ValueError(
                    "No drivable truck route connects these two locations. Please verify both points are on a connected road network."
                )
        except requests.RequestException as exc:
            logger.warning("Mapbox Directions failed, falling back to OSRM: %s", exc)

    url = f"{OSRM_BASE_URL}/{coord_str}"
    params = {
        "alternatives": alternatives if len(coords) == 2 else "false",
        "overview": "full",
        "geometries": "geojson",
        "steps": "true",
    }
    resp = HTTP_SESSION.get(url, params=params, timeout=25)
    resp.raise_for_status()
    data = resp.json()
    if data.get("code") != "Ok":
        raise ValueError(
            data.get("message") or "No drivable truck route found between these locations."
        )
    return data.get("routes", [])


def _route_signature(route: dict[str, Any]) -> tuple[int, int]:
    """Coarse signature to deduplicate nearly identical routes."""
    coords = route["geometry"]["coordinates"]
    mid = coords[len(coords) // 2] if coords else [0.0, 0.0]
    dist_bucket = round(route["distance"] / 5000)
    mid_bucket = (round(mid[0], 1), round(mid[1], 1))
    return (dist_bucket, hash(mid_bucket))


def _is_similar_route(a: dict[str, Any], b: dict[str, Any]) -> bool:
    coords_a = a["geometry"]["coordinates"]
    coords_b = b["geometry"]["coordinates"]
    if not coords_a or not coords_b:
        return False
    mid_a = coords_a[len(coords_a) // 2]
    mid_b = coords_b[len(coords_b) // 2]
    mid_diff = haversine_miles(mid_a[1], mid_a[0], mid_b[1], mid_b[0])
    dist_diff = abs(a["distance"] - b["distance"]) / max(1.0, a["distance"])
    return mid_diff < 5.0 and dist_diff < 0.03


def _build_route_name(route: dict[str, Any], index: int) -> str:
    """Extract a descriptive highway name from OSRM leg summary."""
    legs = route.get("legs", [])
    summaries = [leg.get("summary", "").strip() for leg in legs if leg.get("summary", "").strip()]
    label = " / ".join(dict.fromkeys(summaries))
    if label:
        return f"Route {index + 1} · {label}"
    return f"Route {index + 1}"


def get_three_routes(
    origin_lat: float,
    origin_lon: float,
    dest_lat: float,
    dest_lon: float,
) -> list[dict[str, Any]]:
    """Fetch up to 3 distinct driving routes between origin and destination."""
    cache_key = (
        "osrm:v1:"
        + hashlib.sha256(
            f"{origin_lat:.4f},{origin_lon:.4f}->{dest_lat:.4f},{dest_lon:.4f}".encode()
        ).hexdigest()[:24]
    )
    cached = cache.get(cache_key)
    if cached is not None:
        return cached

    routes = _fetch_directions([(origin_lat, origin_lon), (dest_lat, dest_lon)], alternatives=3)
    unique_routes: list[dict[str, Any]] = []
    for r in routes:
        if not any(_is_similar_route(r, existing) for existing in unique_routes):
            unique_routes.append(r)

    # If fewer than 3 distinct routes returned, probe perpendicular corridor offsets
    if len(unique_routes) < 3:
        for offset in (0.14, -0.14, 0.24, -0.24):
            if len(unique_routes) >= 3:
                break
            wp_lat, wp_lon = _offset_midpoint(origin_lat, origin_lon, dest_lat, dest_lon, offset)
            try:
                alt_routes = _fetch_directions(
                    [(origin_lat, origin_lon), (wp_lat, wp_lon), (dest_lat, dest_lon)],
                    alternatives=1,
                )
                for r in alt_routes:
                    if not any(_is_similar_route(r, existing) for existing in unique_routes):
                        unique_routes.append(r)
                        break
            except Exception as exc:
                logger.debug("Offset route probe (%s) skipped: %s", offset, exc)

    selected = unique_routes[:3]
    for idx, r in enumerate(selected):
        r["route_id"] = f"route-{idx + 1}"
        r["name"] = _build_route_name(r, idx)

    if selected:
        cache.set(cache_key, selected, timeout=1800)
    return selected


def _build_step_profile(route: dict[str, Any]) -> list[tuple[float, float]]:
    """Build cumulative (miles, duration_seconds) profile from OSRM steps for accurate ETAs."""
    profile: list[tuple[float, float]] = [(0.0, 0.0)]
    cum_miles = 0.0
    cum_sec = 0.0
    for leg in route.get("legs", []):
        for step in leg.get("steps", []):
            cum_miles += float(step.get("distance", 0.0)) / METERS_PER_MILE
            cum_sec += float(step.get("duration", 0.0))
            profile.append((cum_miles, cum_sec))
    return profile


def _interpolate_duration(
    target_miles: float,
    total_miles: float,
    total_duration_sec: float,
    profile: list[tuple[float, float]],
) -> float:
    if total_miles <= 0:
        return 0.0
    if len(profile) >= 2 and profile[-1][0] > 0:
        scale_m = profile[-1][0] / total_miles
        scaled_target = target_miles * scale_m
        for i in range(1, len(profile)):
            m0, t0 = profile[i - 1]
            m1, t1 = profile[i]
            if scaled_target <= m1 or i == len(profile) - 1:
                if m1 <= m0:
                    return t1
                frac = max(0.0, min(1.0, (scaled_target - m0) / (m1 - m0)))
                return t0 + frac * (t1 - t0)
    return (target_miles / total_miles) * total_duration_sec


def sample_route_checkpoints(
    route: dict[str, Any],
    interval_miles: int,
    departure_dt: datetime,
) -> list[dict[str, Any]]:
    """Sample checkpoints every `interval_miles` (10 / 25 / 50) along the route polyline."""
    coords = route["geometry"]["coordinates"]  # [[lon, lat], ...]
    if not coords:
        return []

    total_miles = float(route["distance"]) / METERS_PER_MILE
    total_duration_sec = float(route["duration"])
    step_profile = _build_step_profile(route)

    # Precompute cumulative polyline distances in miles
    cum_dists: list[float] = [0.0]
    for i in range(1, len(coords)):
        lon0, lat0 = coords[i - 1]
        lon1, lat1 = coords[i]
        cum_dists.append(cum_dists[-1] + haversine_miles(lat0, lon0, lat1, lon1))

    poly_total = cum_dists[-1] if cum_dists[-1] > 0 else total_miles
    scale = total_miles / poly_total if poly_total > 0 else 1.0

    # Target distances in miles: 0, interval, 2*interval, ..., total_miles
    targets: list[float] = [0.0]
    d = float(interval_miles)
    while d < total_miles - 0.5:
        targets.append(d)
        d += float(interval_miles)
    if total_miles > 0.1:
        targets.append(total_miles)

    checkpoints: list[dict[str, Any]] = []
    seg_idx = 1

    for idx, target_mile in enumerate(targets):
        poly_target = target_mile / scale if scale > 0 else 0.0
        while seg_idx < len(cum_dists) - 1 and cum_dists[seg_idx] < poly_target:
            seg_idx += 1

        d0 = cum_dists[seg_idx - 1] if seg_idx > 0 else 0.0
        d1 = cum_dists[seg_idx]
        lon0, lat0 = coords[max(0, seg_idx - 1)]
        lon1, lat1 = coords[seg_idx]

        if d1 > d0:
            frac = max(0.0, min(1.0, (poly_target - d0) / (d1 - d0)))
        else:
            frac = 0.0

        lat = lat0 + frac * (lat1 - lat0)
        lon = lon0 + frac * (lon1 - lon0)

        elapsed_sec = _interpolate_duration(
            target_mile, total_miles, total_duration_sec, step_profile
        )
        eta_dt = departure_dt + timedelta(seconds=elapsed_sec)

        # Segment miles represented by this checkpoint (midpoint-to-midpoint)
        prev_mile = targets[idx - 1] if idx > 0 else 0.0
        next_mile = targets[idx + 1] if idx < len(targets) - 1 else total_miles
        if idx == 0:
            segment_miles = (next_mile - target_mile) / 2.0
        elif idx == len(targets) - 1:
            segment_miles = (target_mile - prev_mile) / 2.0
        else:
            segment_miles = (next_mile - prev_mile) / 2.0

        checkpoints.append(
            {
                "index": idx,
                "lat": round(lat, 5),
                "lon": round(lon, 5),
                "distance_miles": round(target_mile, 1),
                "segment_miles": round(max(0.0, segment_miles), 2),
                "elapsed_minutes": round(elapsed_sec / 60.0, 1),
                "eta_iso": eta_dt.isoformat(),
            }
        )

    return checkpoints
