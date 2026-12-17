"""Global geocoding and location autocomplete using Mapbox, Photon, and Nominatim."""

from __future__ import annotations

import hashlib
import logging
import re
from typing import Any
from urllib.parse import quote

import requests
from django.core.cache import cache

from .http_client import HTTP_SESSION, get_mapbox_token

logger = logging.getLogger(__name__)

MAPBOX_GEOCODE_URL = "https://api.mapbox.com/geocoding/v5/mapbox.places"
PHOTON_URL = "https://photon.komoot.io/api/"
NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
USER_AGENT = "SpotterWeatherTruckRouting/1.0"

COORD_PATTERN = re.compile(r"^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$")


def _cache_key(prefix: str, value: str) -> str:
    digest = hashlib.sha256(value.strip().lower().encode("utf-8")).hexdigest()[:24]
    return f"geo:{prefix}:{digest}"


def _parse_raw_coords(query: str) -> dict[str, Any] | None:
    match = COORD_PATTERN.match(query)
    if not match:
        return None
    lat, lon = float(match.group(1)), float(match.group(2))
    if -90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0:
        return {
            "label": f"{lat:.4f}, {lon:.4f}",
            "lat": lat,
            "lon": lon,
            "state": "",
            "country": "",
        }
    return None


def _format_photon_feature(feature: dict[str, Any]) -> dict[str, Any]:
    props = feature.get("properties", {})
    coords = feature.get("geometry", {}).get("coordinates", [0.0, 0.0])
    parts = [
        props.get("name"),
        props.get("city") or props.get("town") or props.get("village"),
        props.get("state"),
        props.get("country"),
    ]
    deduped: list[str] = []
    for p in parts:
        if p and p not in deduped:
            deduped.append(p)
    label = ", ".join(deduped) or props.get("country", "Unknown location")
    return {
        "label": label,
        "lat": float(coords[1]),
        "lon": float(coords[0]),
        "state": props.get("state") or "",
        "country": props.get("country") or "",
    }


def search_locations(query: str, limit: int = 6) -> list[dict[str, Any]]:
    """Return global geocoding autocomplete suggestions for any place or coordinates."""
    cleaned = query.strip()
    if len(cleaned) < 2:
        return []

    raw_coord = _parse_raw_coords(cleaned)
    if raw_coord:
        return [raw_coord]

    key = _cache_key("search_v2", f"{cleaned}:{limit}")
    cached = cache.get(key)
    if cached is not None:
        return cached

    results: list[dict[str, Any]] = []
    token = get_mapbox_token()

    # 1. Primary: Mapbox Global Geocoding API
    if token:
        try:
            url = f"{MAPBOX_GEOCODE_URL}/{quote(cleaned)}.json"
            resp = HTTP_SESSION.get(
                url,
                params={
                    "access_token": token,
                    "limit": limit,
                    "autocomplete": "true",
                    "language": "en",
                },
                timeout=8,
            )
            resp.raise_for_status()
            for feat in resp.json().get("features", []):
                center = feat.get("center", [0.0, 0.0])
                results.append(
                    {
                        "label": feat.get("place_name") or feat.get("text") or cleaned,
                        "lat": float(center[1]),
                        "lon": float(center[0]),
                        "state": "",
                        "country": "",
                    }
                )
        except requests.RequestException as exc:
            logger.warning("Mapbox geocoding failed for %r: %s", cleaned, exc)

    # 2. Fallback: Photon
    if not results:
        try:
            resp = HTTP_SESSION.get(
                PHOTON_URL,
                params={"q": cleaned, "limit": limit, "lang": "en"},
                headers={"User-Agent": USER_AGENT},
                timeout=8,
            )
            resp.raise_for_status()
            seen_labels: set[str] = set()
            for feat in resp.json().get("features", []):
                item = _format_photon_feature(feat)
                if item["label"] not in seen_labels:
                    seen_labels.add(item["label"])
                    results.append(item)
        except requests.RequestException as exc:
            logger.warning("Photon geocoding failed for %r: %s", cleaned, exc)

    # 3. Fallback: Nominatim
    if not results:
        try:
            resp = HTTP_SESSION.get(
                NOMINATIM_URL,
                params={"q": cleaned, "format": "jsonv2", "limit": limit},
                headers={"User-Agent": USER_AGENT},
                timeout=8,
            )
            resp.raise_for_status()
            for row in resp.json():
                results.append(
                    {
                        "label": row.get("display_name", cleaned),
                        "lat": float(row["lat"]),
                        "lon": float(row["lon"]),
                        "state": "",
                        "country": "",
                    }
                )
        except requests.RequestException as exc:
            logger.warning("Nominatim fallback failed for %r: %s", cleaned, exc)

    if results:
        cache.set(key, results, timeout=3600)
    return results


def resolve_location(query: str) -> dict[str, Any]:
    """Resolve a single location string or 'lat, lon' to coordinates."""
    results = search_locations(query, limit=1)
    if not results:
        raise ValueError(
            f"Could not geocode location: '{query}'. Please enter a valid city, address, or lat, lon."
        )
    return results[0]
