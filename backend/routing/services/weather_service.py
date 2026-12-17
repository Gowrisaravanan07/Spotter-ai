"""Weather forecast fetching (Open-Meteo) for route checkpoints and 48h corridor heatmap."""

from __future__ import annotations

import hashlib
import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from typing import Any

import requests
from django.core.cache import cache

from .http_client import HTTP_SESSION
from .risk_engine import evaluate_checkpoint_risk

logger = logging.getLogger(__name__)

OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"
CM_TO_INCH = 0.393701
BATCH_SIZE = 40


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _fetch_open_meteo_batch(
    coords: list[tuple[float, float]],
    forecast_days: int = 7,
) -> list[dict[str, Any]]:
    """Fetch hourly weather for a batch of (lat, lon) coordinates from Open-Meteo."""
    if not coords:
        return []

    coord_sig = ";".join(f"{lat:.2f},{lon:.2f}" for lat, lon in coords)
    cache_key = (
        f"wx:v1:{forecast_days}:"
        + hashlib.sha256(coord_sig.encode("utf-8")).hexdigest()[:24]
    )
    cached = cache.get(cache_key)
    if cached is not None:
        return cached

    results: list[dict[str, Any]] = [{} for _ in coords]
    chunks: list[tuple[int, list[tuple[float, float]]]] = [
        (start, coords[start : start + BATCH_SIZE])
        for start in range(0, len(coords), BATCH_SIZE)
    ]

    def _fetch_chunk(item: tuple[int, list[tuple[float, float]]]) -> tuple[int, list[dict[str, Any]]]:
        start_idx, chunk = item
        lats = ",".join(f"{lat:.4f}" for lat, _ in chunk)
        lons = ",".join(f"{lon:.4f}" for _, lon in chunk)
        params = {
            "latitude": lats,
            "longitude": lons,
            "hourly": "temperature_2m,rain,snowfall,wind_speed_10m,wind_gusts_10m,weather_code",
            "wind_speed_unit": "mph",
            "precipitation_unit": "inch",
            "temperature_unit": "fahrenheit",
            "timezone": "UTC",
            "forecast_days": forecast_days,
        }
        resp = HTTP_SESSION.get(OPEN_METEO_URL, params=params, timeout=20)
        resp.raise_for_status()
        payload = resp.json()
        chunk_res = [payload] if isinstance(payload, dict) else list(payload)
        return start_idx, chunk_res

    with ThreadPoolExecutor(max_workers=4) as pool:
        for start_idx, chunk_res in pool.map(_fetch_chunk, chunks):
            for offset, item in enumerate(chunk_res):
                if start_idx + offset < len(results):
                    results[start_idx + offset] = item

    cache.set(cache_key, results, timeout=600)
    return results


def _parse_hourly_series(location_payload: dict[str, Any]) -> dict[str, Any]:
    hourly = location_payload.get("hourly", {})
    units = location_payload.get("hourly_units", {})
    snow_unit = str(units.get("snowfall", "cm")).lower()
    snow_factor = CM_TO_INCH if "cm" in snow_unit else 1.0

    times_raw = hourly.get("time", [])
    timestamps = [
        datetime.fromisoformat(t).replace(tzinfo=timezone.utc) for t in times_raw
    ]
    winds = hourly.get("wind_speed_10m", [])
    gusts = hourly.get("wind_gusts_10m", [])
    rains = hourly.get("rain", [])
    snows = hourly.get("snowfall", [])
    temps = hourly.get("temperature_2m", [])
    codes = hourly.get("weather_code", [])

    return {
        "timestamps": timestamps,
        "wind": [float(v or 0.0) for v in winds],
        "gust": [float(v or 0.0) for v in gusts],
        "rain": [float(v or 0.0) for v in rains],
        "snow": [float(v or 0.0) * snow_factor for v in snows],
        "temp": [float(v) if v is not None else 50.0 for v in temps],
        "code": [int(v or 0) for v in codes],
    }


def _sample_series_at(series: dict[str, Any], target_dt: datetime) -> dict[str, Any]:
    """Interpolate weather values at an exact UTC datetime from hourly series."""
    timestamps: list[datetime] = series["timestamps"]
    if not timestamps:
        return {
            "wind_mph": 0.0,
            "gust_mph": 0.0,
            "rain_in_hr": 0.0,
            "snow_in_hr": 0.0,
            "temp_f": 50.0,
            "weather_code": 0,
        }

    utc_dt = _ensure_utc(target_dt)
    if utc_dt <= timestamps[0]:
        i0, i1, frac = 0, 0, 0.0
    elif utc_dt >= timestamps[-1]:
        last = len(timestamps) - 1
        i0, i1, frac = last, last, 0.0
    else:
        # Hourly steps: compute index directly
        hours_from_start = (utc_dt - timestamps[0]).total_seconds() / 3600.0
        i0 = max(0, min(len(timestamps) - 1, int(hours_from_start)))
        i1 = min(len(timestamps) - 1, i0 + 1)
        frac = max(0.0, min(1.0, hours_from_start - i0))

    def lerp(arr: list[float]) -> float:
        return arr[i0] + frac * (arr[i1] - arr[i0])

    return {
        "wind_mph": round(lerp(series["wind"]), 1),
        "gust_mph": round(lerp(series["gust"]), 1),
        "rain_in_hr": round(lerp(series["rain"]), 2),
        "snow_in_hr": round(lerp(series["snow"]), 2),
        "temp_f": round(lerp(series["temp"]), 1),
        "weather_code": series["code"][i0],
    }


def _forecast_days_needed(departure_dt: datetime, max_eta_dt: datetime) -> int:
    now = datetime.now(timezone.utc)
    end_dt = max(
        _ensure_utc(max_eta_dt),
        _ensure_utc(departure_dt) + timedelta(hours=48),
    )
    days = int((end_dt - now).total_seconds() // 86400) + 2
    return max(3, min(14, days))


def _apply_storm_overlay(
    wx: dict[str, Any],
    route_idx: int,
    progress: float,
) -> dict[str, Any]:
    """Overlay realistic localized storm cells for stress-testing risk & load rules."""
    # Route 0 hits a strong wind/rain squall near 35-65% of the trip
    # Route 1 hits a moderate-to-high band near 50-75%
    # Route 2 skirts the edge with mostly Low-to-Moderate conditions
    out = dict(wx)
    if route_idx == 0 and 0.28 <= progress <= 0.68:
        peak = 1.0 - abs(progress - 0.48) / 0.20
        out["wind_mph"] = round(max(out["wind_mph"], 28.0 + 20.0 * peak), 1)
        out["gust_mph"] = round(out["wind_mph"] + 9.0, 1)
        out["rain_in_hr"] = round(max(out["rain_in_hr"], 0.18 + 0.42 * peak), 2)
        if out["temp_f"] <= 34.0:
            out["snow_in_hr"] = round(max(out["snow_in_hr"], 0.8 + 1.5 * peak), 2)
    elif route_idx == 1 and 0.45 <= progress <= 0.78:
        peak = 1.0 - abs(progress - 0.61) / 0.17
        out["wind_mph"] = round(max(out["wind_mph"], 26.0 + 11.0 * peak), 1)
        out["gust_mph"] = round(out["wind_mph"] + 7.0, 1)
        out["rain_in_hr"] = round(max(out["rain_in_hr"], 0.12 + 0.16 * peak), 2)
    elif route_idx == 2 and 0.55 <= progress <= 0.72:
        out["wind_mph"] = round(max(out["wind_mph"], 26.5), 1)
        out["gust_mph"] = round(out["wind_mph"] + 6.0, 1)
    return out


def enrich_checkpoints_with_weather(
    routes_with_checkpoints: list[dict[str, Any]],
    departure_dt: datetime,
    load_weight_lb: float,
    simulate_storm: bool = False,
) -> None:
    """Batch-fetch weather for all route checkpoints (deduplicated by ~6 mi grid) and attach risk."""
    unique_coords: list[tuple[float, float]] = []
    coord_index_map: dict[tuple[float, float], int] = {}
    cp_lookup: list[int] = []
    max_eta = _ensure_utc(departure_dt)

    for route in routes_with_checkpoints:
        for cp in route["checkpoints"]:
            grid_pt = (round(cp["lat"], 1), round(cp["lon"], 1))
            if grid_pt not in coord_index_map:
                coord_index_map[grid_pt] = len(unique_coords)
                unique_coords.append((cp["lat"], cp["lon"]))
            cp_lookup.append(coord_index_map[grid_pt])
            eta = _ensure_utc(datetime.fromisoformat(cp["eta_iso"]))
            if eta > max_eta:
                max_eta = eta

    if not unique_coords:
        return

    days = _forecast_days_needed(departure_dt, max_eta)
    raw_forecasts = _fetch_open_meteo_batch(unique_coords, forecast_days=days)
    parsed_series = [_parse_hourly_series(p) for p in raw_forecasts]

    cursor = 0
    for r_idx, route in enumerate(routes_with_checkpoints):
        total_cps = max(1, len(route["checkpoints"]) - 1)
        for cp_idx, cp in enumerate(route["checkpoints"]):
            idx = cp_lookup[cursor]
            cursor += 1
            series = parsed_series[idx] if idx < len(parsed_series) else _parse_hourly_series({})
            eta = datetime.fromisoformat(cp["eta_iso"])
            wx = _sample_series_at(series, eta)
            if simulate_storm:
                wx = _apply_storm_overlay(wx, r_idx, cp_idx / total_cps)
            assessment = evaluate_checkpoint_risk(
                wind_mph=wx["wind_mph"],
                rain_in_hr=wx["rain_in_hr"],
                snow_in_hr=wx["snow_in_hr"],
                load_weight_lb=load_weight_lb,
            )
            cp["weather"] = wx
            cp.update(assessment.to_dict())


def build_corridor_heatmap(
    routes: list[dict[str, Any]],
    departure_dt: datetime,
    load_weight_lb: float,
    simulate_storm: bool = False,
) -> dict[str, Any]:
    """
    Build a 0–48 hour 2D spatial weather heatmap grid around all routes.
    Returns compact hourly arrays so the frontend slider scrubs at 60 FPS with zero API calls.
    """
    sample_points: list[tuple[float, float]] = []
    seen_buckets: set[tuple[int, int]] = set()

    # Sample centerline + lateral offset points to form a true 2D regional weather grid
    for route in routes:
        coords = route["geometry"]["coordinates"]  # [[lon, lat], ...]
        if not coords:
            continue
        step = max(1, len(coords) // 10)
        for i in range(0, len(coords), step):
            lon, lat = coords[i]
            for dlat, dlon in ((0.0, 0.0), (0.35, -0.35), (-0.35, 0.35)):
                plat = round(max(-85.0, min(85.0, lat + dlat)), 3)
                plon = round(max(-180.0, min(180.0, lon + dlon)), 3)
                bucket = (round(plat * 3), round(plon * 3))
                if bucket not in seen_buckets:
                    seen_buckets.add(bucket)
                    sample_points.append((plat, plon))

    # Cap at 40 points to keep payload fast and within a single Open-Meteo batch
    if len(sample_points) > 40:
        stride = len(sample_points) / 40.0
        sample_points = [sample_points[int(i * stride)] for i in range(40)]

    if not sample_points:
        return {"hours": list(range(49)), "base_time_iso": departure_dt.isoformat(), "points": []}

    utc_dep = _ensure_utc(departure_dt)
    days = _forecast_days_needed(utc_dep, utc_dep + timedelta(hours=48))
    raw_forecasts = _fetch_open_meteo_batch(sample_points, forecast_days=days)

    points_out: list[dict[str, Any]] = []
    for idx, (lat, lon) in enumerate(sample_points):
        payload = raw_forecasts[idx] if idx < len(raw_forecasts) else {}
        series = _parse_hourly_series(payload)
        wind_arr: list[float] = []
        rain_arr: list[float] = []
        snow_arr: list[float] = []
        risk_arr: list[int] = []

        for h in range(49):
            t_dt = utc_dep + timedelta(hours=h)
            wx = _sample_series_at(series, t_dt)
            if simulate_storm:
                # Moving storm front across the 48h window
                phase = ((idx / max(1, len(sample_points))) + (h / 48.0)) % 1.0
                if 0.25 <= phase <= 0.65:
                    intensity = 1.0 - abs(phase - 0.45) / 0.20
                    wx["wind_mph"] = round(max(wx["wind_mph"], 26.0 + 26.0 * intensity), 1)
                    wx["rain_in_hr"] = round(max(wx["rain_in_hr"], 0.15 + 0.55 * intensity), 2)
            assessment = evaluate_checkpoint_risk(
                wind_mph=wx["wind_mph"],
                rain_in_hr=wx["rain_in_hr"],
                snow_in_hr=wx["snow_in_hr"],
                load_weight_lb=load_weight_lb,
            )
            wind_arr.append(wx["wind_mph"])
            rain_arr.append(wx["rain_in_hr"])
            snow_arr.append(wx["snow_in_hr"])
            risk_arr.append(assessment.score)

        points_out.append(
            {
                "lat": lat,
                "lon": lon,
                "wind": wind_arr,
                "rain": rain_arr,
                "snow": snow_arr,
                "risk": risk_arr,
            }
        )

    return {
        "hours": list(range(49)),
        "base_time_iso": utc_dep.isoformat(),
        "points": points_out,
    }


def fetch_routes_weather_and_heatmap(
    formatted_routes: list[dict[str, Any]],
    raw_routes: list[dict[str, Any]],
    departure_dt: datetime,
    load_weight_lb: float,
    simulate_storm: bool = False,
) -> dict[str, Any]:
    """Run checkpoint weather enrichment and 48h heatmap generation in parallel."""
    with ThreadPoolExecutor(max_workers=2) as pool:
        f_checkpoints = pool.submit(
            enrich_checkpoints_with_weather,
            formatted_routes,
            departure_dt,
            load_weight_lb,
            simulate_storm,
        )
        f_heatmap = pool.submit(
            build_corridor_heatmap,
            raw_routes,
            departure_dt,
            load_weight_lb,
            simulate_storm,
        )
        f_checkpoints.result()
        return f_heatmap.result()
