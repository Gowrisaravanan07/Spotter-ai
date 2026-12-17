"""REST API views for Weather-Aware Truck Routing."""

from __future__ import annotations

import logging
from datetime import timezone
from typing import Any

from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .serializers import RoutePlanRequestSerializer
from .services.geocoding import resolve_location, search_locations
from .services.risk_engine import rank_routes, summarize_route_risk
from .services.routing_service import (
    METERS_PER_MILE,
    get_three_routes,
    sample_route_checkpoints,
)
from .services.weather_service import (
    build_corridor_heatmap,
    enrich_checkpoints_with_weather,
    fetch_routes_weather_and_heatmap,
)

logger = logging.getLogger(__name__)


def _resolve_endpoint(data: dict[str, Any]) -> dict[str, Any]:
    if "lat" in data and "lon" in data:
        return {
            "label": data.get("label") or data.get("query") or f"{data['lat']:.4f}, {data['lon']:.4f}",
            "lat": float(data["lat"]),
            "lon": float(data["lon"]),
        }
    return resolve_location(data["query"])


@api_view(["GET"])
def health_check(request):
    return Response({"status": "ok", "service": "spotter-weather-truck-routing"})


@api_view(["GET"])
def geocode_search(request):
    query = request.query_params.get("q", "")
    if len(query.strip()) < 2:
        return Response({"results": []})
    results = search_locations(query, limit=6)
    return Response({"results": results})


@api_view(["POST"])
def plan_route(request):
    serializer = RoutePlanRequestSerializer(data=request.data)
    if not serializer.is_valid():
        return Response(
            {"error": "Invalid request parameters", "details": serializer.errors},
            status=status.HTTP_400_BAD_REQUEST,
        )

    validated = serializer.validated_data
    departure_dt = validated["departure_time"]
    if departure_dt.tzinfo is None:
        departure_dt = departure_dt.replace(tzinfo=timezone.utc)
    load_weight_lb = float(validated["load_weight_lb"])
    interval_miles = int(validated["sample_interval_miles"])
    simulate_storm = bool(validated.get("simulate_storm", False))

    try:
        origin = _resolve_endpoint(validated["origin"])
        destination = _resolve_endpoint(validated["destination"])
    except ValueError as exc:
        return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

    try:
        raw_routes = get_three_routes(
            origin["lat"], origin["lon"], destination["lat"], destination["lon"]
        )
    except ValueError as exc:
        return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception as exc:
        logger.exception("Routing service failure")
        return Response(
            {"error": f"Routing service unavailable: {exc}"},
            status=status.HTTP_502_BAD_GATEWAY,
        )

    if not raw_routes:
        return Response(
            {"error": "No driving routes found between the selected locations."},
            status=status.HTTP_404_NOT_FOUND,
        )

    formatted_routes: list[dict[str, Any]] = []
    for r in raw_routes:
        checkpoints = sample_route_checkpoints(r, interval_miles, departure_dt)
        formatted_routes.append(
            {
                "route_id": r["route_id"],
                "name": r["name"],
                "distance_miles": round(float(r["distance"]) / METERS_PER_MILE, 1),
                "duration_seconds": round(float(r["duration"])),
                "duration_minutes": round(float(r["duration"]) / 60.0, 1),
                "geometry": r["geometry"],
                "checkpoints": checkpoints,
            }
        )

    try:
        heatmap = fetch_routes_weather_and_heatmap(
            formatted_routes,
            raw_routes,
            departure_dt,
            load_weight_lb,
            simulate_storm=simulate_storm,
        )
    except Exception as exc:
        logger.exception("Weather service failure")
        return Response(
            {"error": f"Weather forecast service unavailable: {exc}"},
            status=status.HTTP_502_BAD_GATEWAY,
        )

    for route in formatted_routes:
        route["risk_summary"] = summarize_route_risk(route["checkpoints"])

    ranked_routes = rank_routes(formatted_routes)

    return Response(
        {
            "origin": origin,
            "destination": destination,
            "departure_time": departure_dt.isoformat(),
            "load_weight_lb": load_weight_lb,
            "sample_interval_miles": interval_miles,
            "routes": ranked_routes,
            "heatmap": heatmap,
        }
    )
