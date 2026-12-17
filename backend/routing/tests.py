"""Unit and API tests for Weather-Aware Truck Routing."""

from __future__ import annotations

from datetime import datetime, timezone
from unittest.mock import patch

from django.test import TestCase
from rest_framework.test import APIClient

from routing.services.geocoding import _parse_raw_coords
from routing.services.risk_engine import (
    classify_rain,
    classify_snow,
    classify_wind,
    evaluate_checkpoint_risk,
    rank_routes,
    summarize_route_risk,
)
from routing.services.routing_service import sample_route_checkpoints


class RiskEngineTests(TestCase):
    def test_wind_base_thresholds(self):
        self.assertEqual(classify_wind(24.9, 10_000)[0], "Low")
        self.assertEqual(classify_wind(25.0, 10_000)[0], "Moderate")
        self.assertEqual(classify_wind(34.9, 10_000)[0], "Moderate")
        self.assertEqual(classify_wind(35.0, 10_000)[0], "High")
        self.assertEqual(classify_wind(44.9, 10_000)[0], "High")
        self.assertEqual(classify_wind(45.0, 10_000)[0], "Severe")
        self.assertEqual(classify_wind(54.9, 10_000)[0], "Severe")
        self.assertEqual(classify_wind(55.0, 10_000)[0], "No Travel")

    def test_load_weight_escalation_rules(self):
        # ≥55 mph -> No Travel for any load
        self.assertEqual(classify_wind(55.0, 0)[0], "No Travel")

        # 45–54 mph + >30,000 lb -> No Travel
        level_light, adj_light, _ = classify_wind(48.0, 30_000)
        level_heavy, adj_heavy, _ = classify_wind(48.0, 30_001)
        self.assertEqual(level_light, "Severe")
        self.assertFalse(adj_light)
        self.assertEqual(level_heavy, "No Travel")
        self.assertTrue(adj_heavy)

        # 35–44 mph + >40,000 lb -> Severe
        level_med, adj_med, _ = classify_wind(40.0, 40_000)
        level_xl, adj_xl, _ = classify_wind(40.0, 40_001)
        self.assertEqual(level_med, "High")
        self.assertFalse(adj_med)
        self.assertEqual(level_xl, "Severe")
        self.assertTrue(adj_xl)

    def test_rain_and_snow_thresholds(self):
        self.assertEqual(classify_rain(0.05)[0], "Low")
        self.assertEqual(classify_rain(0.10)[0], "Moderate")
        self.assertEqual(classify_rain(0.25)[0], "High")
        self.assertEqual(classify_rain(0.50)[0], "Severe")
        self.assertEqual(classify_rain(1.00)[0], "Severe")
        self.assertEqual(classify_rain(1.01)[0], "No Travel")

        self.assertEqual(classify_snow(0.4)[0], "Low")
        self.assertEqual(classify_snow(0.5)[0], "Moderate")
        self.assertEqual(classify_snow(1.0)[0], "High")
        self.assertEqual(classify_snow(2.0)[0], "Severe")
        self.assertEqual(classify_snow(3.0)[0], "Severe")
        self.assertEqual(classify_snow(3.1)[0], "No Travel")

    def test_combined_checkpoint_risk(self):
        res = evaluate_checkpoint_risk(
            wind_mph=38.0,
            rain_in_hr=0.60,
            snow_in_hr=0.0,
            load_weight_lb=25_000,
        )
        self.assertEqual(res.level, "Severe")
        self.assertEqual(res.dominant_factor, "Rain")

    def test_route_ranking_priority(self):
        routes = [
            {
                "route_id": "r1",
                "duration_seconds": 3600,
                "risk_summary": {
                    "no_travel_miles": 0.0,
                    "severe_miles": 20.0,
                    "high_miles": 0.0,
                    "average_risk": 1.5,
                    "has_no_travel": False,
                },
            },
            {
                "route_id": "r2",
                "duration_seconds": 5400,
                "risk_summary": {
                    "no_travel_miles": 0.0,
                    "severe_miles": 0.0,
                    "high_miles": 30.0,
                    "average_risk": 2.0,
                    "has_no_travel": False,
                },
            },
            {
                "route_id": "r3",
                "duration_seconds": 6000,
                "risk_summary": {
                    "no_travel_miles": 0.0,
                    "severe_miles": 0.0,
                    "high_miles": 10.0,
                    "average_risk": 2.1,
                    "has_no_travel": False,
                },
            },
        ]
        ranked = rank_routes(routes)
        # r3 has 0 severe and fewest high miles (10 vs 30), so it wins even though longer
        self.assertEqual([r["route_id"] for r in ranked], ["r3", "r2", "r1"])
        self.assertTrue(ranked[0]["is_recommended"])
        self.assertFalse(ranked[1]["is_recommended"])


class CheckpointSamplingTests(TestCase):
    def test_sample_every_25_miles(self):
        # Straight line roughly ~100 miles along equator
        fake_route = {
            "distance": 100.0 * 1609.344,
            "duration": 7200.0,
            "geometry": {
                "type": "LineString",
                "coordinates": [[0.0, 0.0], [1.448, 0.0]],
            },
            "legs": [
                {
                    "steps": [
                        {"distance": 50.0 * 1609.344, "duration": 3600.0},
                        {"distance": 50.0 * 1609.344, "duration": 3600.0},
                    ]
                }
            ],
        }
        dep = datetime(2026, 12, 16, 8, 0, tzinfo=timezone.utc)
        cps = sample_route_checkpoints(fake_route, interval_miles=25, departure_dt=dep)
        distances = [c["distance_miles"] for c in cps]
        self.assertEqual(distances, [0.0, 25.0, 50.0, 75.0, 100.0])
        self.assertEqual(cps[2]["elapsed_minutes"], 60.0)
        self.assertAlmostEqual(sum(c["segment_miles"] for c in cps), 100.0, places=1)


class PlanRouteAPITests(TestCase):
    def setUp(self):
        self.client = APIClient()

    def test_health_endpoint(self):
        resp = self.client.get("/api/health/")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["status"], "ok")

    def test_plan_route_validation_error(self):
        resp = self.client.post("/api/plan-route/", data={}, format="json")
        self.assertEqual(resp.status_code, 400)

    @patch("routing.services.weather_service.build_corridor_heatmap")
    @patch("routing.services.weather_service.enrich_checkpoints_with_weather")
    @patch("routing.views.get_three_routes")
    def test_plan_route_success(self, mock_routes, mock_enrich, mock_heatmap):
        mock_routes.return_value = [
            {
                "route_id": "route-1",
                "name": "Route 1 · I-80",
                "distance": 50 * 1609.344,
                "duration": 3600.0,
                "geometry": {
                    "type": "LineString",
                    "coordinates": [[-87.6298, 41.8781], [-86.252, 41.6764]],
                },
                "legs": [{"steps": [{"distance": 50 * 1609.344, "duration": 3600.0}]}],
            }
        ]

        def fake_enrich(routes_list, dep, weight, simulate_storm=False):
            for r in routes_list:
                for cp in r["checkpoints"]:
                    cp["weather"] = {
                        "wind_mph": 15.0,
                        "gust_mph": 20.0,
                        "rain_in_hr": 0.0,
                        "snow_in_hr": 0.0,
                        "temp_f": 42.0,
                        "weather_code": 1,
                    }
                    cp.update(
                        evaluate_checkpoint_risk(15.0, 0.0, 0.0, weight).to_dict()
                    )

        mock_enrich.side_effect = fake_enrich
        mock_heatmap.return_value = {"hours": [0], "base_time_iso": "2026-12-16T08:00:00+00:00", "points": []}

        resp = self.client.post(
            "/api/plan-route/",
            data={
                "origin": {"label": "Chicago, IL", "lat": 41.8781, "lon": -87.6298},
                "destination": {"label": "South Bend, IN", "lat": 41.6764, "lon": -86.252},
                "departure_time": "2026-12-16T08:00:00Z",
                "load_weight_lb": 42000,
                "sample_interval_miles": 25,
            },
            format="json",
        )
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(len(body["routes"]), 1)
        self.assertTrue(body["routes"][0]["is_recommended"])
        self.assertEqual(body["routes"][0]["risk_summary"]["low_miles"], 50.0)

    def test_raw_coordinate_parsing(self):
        parsed = _parse_raw_coords("48.1351, 11.5820")
        self.assertIsNotNone(parsed)
        self.assertAlmostEqual(parsed["lat"], 48.1351)
        self.assertAlmostEqual(parsed["lon"], 11.5820)
        self.assertIsNone(_parse_raw_coords("999.0, 11.5"))

    @patch("routing.services.weather_service.build_corridor_heatmap")
    @patch("routing.services.weather_service.enrich_checkpoints_with_weather")
    @patch("routing.views.get_three_routes")
    @patch("routing.views.resolve_location")
    def test_flexible_string_inputs_and_defaults(
        self, mock_resolve, mock_routes, mock_enrich, mock_heatmap
    ):
        mock_resolve.side_effect = [
            {"label": "Munich, Germany", "lat": 48.1351, "lon": 11.582},
            {"label": "Milan, Italy", "lat": 45.4642, "lon": 9.19},
        ]
        mock_routes.return_value = [
            {
                "route_id": "route-1",
                "name": "Route 1 · A95",
                "distance": 50 * 1609.344,
                "duration": 3600.0,
                "geometry": {
                    "type": "LineString",
                    "coordinates": [[11.582, 48.1351], [9.19, 45.4642]],
                },
                "legs": [{"steps": [{"distance": 50 * 1609.344, "duration": 3600.0}]}],
            }
        ]
        mock_enrich.side_effect = lambda routes_list, dep, weight, simulate_storm=False: [
            cp.update({"weather": {"wind_mph": 10.0, "gust_mph": 14.0, "rain_in_hr": 0.0, "snow_in_hr": 0.0, "temp_f": 45.0, "weather_code": 1}, **evaluate_checkpoint_risk(10.0, 0.0, 0.0, weight).to_dict()})
            for r in routes_list
            for cp in r["checkpoints"]
        ]
        mock_heatmap.return_value = {"hours": [0], "base_time_iso": "2026-12-17T15:00:00+00:00", "points": []}

        resp = self.client.post(
            "/api/plan-route/",
            data={"origin": "Munich, Germany", "destination": "Milan, Italy"},
            format="json",
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["sample_interval_miles"], 25)
