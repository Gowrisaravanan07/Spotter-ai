"""Risk classification and route recommendation engine for Weather-Aware Truck Routing."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any


RISK_LEVELS = ("Low", "Moderate", "High", "Severe", "No Travel")
RISK_SCORE: dict[str, int] = {
    "Low": 1,
    "Moderate": 2,
    "High": 3,
    "Severe": 4,
    "No Travel": 5,
}


@dataclass(frozen=True)
class RiskAssessment:
    level: str
    score: int
    wind_risk: str
    rain_risk: str
    snow_risk: str
    dominant_factor: str
    load_adjusted: bool
    reasons: list[str]

    def to_dict(self) -> dict[str, Any]:
        return {
            "risk_level": self.level,
            "risk_score": self.score,
            "wind_risk": self.wind_risk,
            "rain_risk": self.rain_risk,
            "snow_risk": self.snow_risk,
            "dominant_factor": self.dominant_factor,
            "load_adjusted": self.load_adjusted,
            "reasons": self.reasons,
        }


def classify_wind(wind_mph: float, load_weight_lb: float) -> tuple[str, bool, str | None]:
    """Classify wind risk in mph, applying load weight escalation rules."""
    w = max(0.0, float(wind_mph))
    weight = max(0.0, float(load_weight_lb))

    if w >= 55.0:
        return "No Travel", False, f"Wind {w:.1f} mph (≥55 mph → No Travel)"

    if 45.0 <= w < 55.0:
        if weight > 30_000:
            return (
                "No Travel",
                True,
                f"Wind {w:.1f} mph (45–54 mph) + Load {weight:,.0f} lb (>30,000 lb) → No Travel",
            )
        return "Severe", False, f"Wind {w:.1f} mph (45–54 mph → Severe)"

    if 35.0 <= w < 45.0:
        if weight > 40_000:
            return (
                "Severe",
                True,
                f"Wind {w:.1f} mph (35–44 mph) + Load {weight:,.0f} lb (>40,000 lb) → Severe",
            )
        return "High", False, f"Wind {w:.1f} mph (35–44 mph → High)"

    if 25.0 <= w < 35.0:
        return "Moderate", False, f"Wind {w:.1f} mph (25–34 mph → Moderate)"

    return "Low", False, None


def classify_rain(rain_in_hr: float) -> tuple[str, str | None]:
    """Classify rain risk in inches per hour."""
    r = max(0.0, float(rain_in_hr))
    if r > 1.00:
        return "No Travel", f"Rain {r:.2f} in/hr (>1.00 → No Travel)"
    if 0.50 <= r <= 1.00:
        return "Severe", f"Rain {r:.2f} in/hr (0.50–1.00 → Severe)"
    if 0.25 <= r < 0.50:
        return "High", f"Rain {r:.2f} in/hr (0.25–0.50 → High)"
    if 0.10 <= r < 0.25:
        return "Moderate", f"Rain {r:.2f} in/hr (0.10–0.25 → Moderate)"
    return "Low", None


def classify_snow(snow_in_hr: float) -> tuple[str, str | None]:
    """Classify snowfall risk in inches per hour."""
    s = max(0.0, float(snow_in_hr))
    if s > 3.0:
        return "No Travel", f"Snow {s:.2f} in/hr (>3.0 → No Travel)"
    if 2.0 <= s <= 3.0:
        return "Severe", f"Snow {s:.2f} in/hr (2.0–3.0 → Severe)"
    if 1.0 <= s < 2.0:
        return "High", f"Snow {s:.2f} in/hr (1.0–2.0 → High)"
    if 0.5 <= s < 1.0:
        return "Moderate", f"Snow {s:.2f} in/hr (0.5–1.0 → Moderate)"
    return "Low", None


def evaluate_checkpoint_risk(
    wind_mph: float,
    rain_in_hr: float,
    snow_in_hr: float,
    load_weight_lb: float,
) -> RiskAssessment:
    """Evaluate overall weather + load risk at a single route checkpoint."""
    wind_risk, load_adjusted, wind_reason = classify_wind(wind_mph, load_weight_lb)
    rain_risk, rain_reason = classify_rain(rain_in_hr)
    snow_risk, snow_reason = classify_snow(snow_in_hr)

    factors = [
        ("Wind", RISK_SCORE[wind_risk], wind_risk),
        ("Rain", RISK_SCORE[rain_risk], rain_risk),
        ("Snow", RISK_SCORE[snow_risk], snow_risk),
    ]
    dominant_name, max_score, overall_level = max(factors, key=lambda item: item[1])
    if max_score == 1:
        dominant_name = "Clear"

    reasons = [r for r in (wind_reason, rain_reason, snow_reason) if r is not None]

    return RiskAssessment(
        level=overall_level,
        score=max_score,
        wind_risk=wind_risk,
        rain_risk=rain_risk,
        snow_risk=snow_risk,
        dominant_factor=dominant_name,
        load_adjusted=load_adjusted,
        reasons=reasons,
    )


def summarize_route_risk(checkpoints: list[dict[str, Any]]) -> dict[str, Any]:
    """Aggregate segment-weighted risk miles and average risk score for a route."""
    miles_by_level = {level: 0.0 for level in RISK_LEVELS}
    total_weighted_score = 0.0
    total_segment_miles = 0.0
    max_score = 1
    load_adjusted_count = 0

    for cp in checkpoints:
        seg_miles = float(cp.get("segment_miles", 0.0))
        level = cp["risk_level"]
        score = int(cp["risk_score"])
        miles_by_level[level] = miles_by_level.get(level, 0.0) + seg_miles
        total_weighted_score += score * seg_miles
        total_segment_miles += seg_miles
        if score > max_score:
            max_score = score
        if cp.get("load_adjusted"):
            load_adjusted_count += 1

    if total_segment_miles > 0:
        avg_risk = total_weighted_score / total_segment_miles
    elif checkpoints:
        avg_risk = sum(cp["risk_score"] for cp in checkpoints) / len(checkpoints)
    else:
        avg_risk = 1.0

    max_risk_level = next(lvl for lvl, sc in RISK_SCORE.items() if sc == max_score)

    return {
        "no_travel_miles": round(miles_by_level["No Travel"], 1),
        "severe_miles": round(miles_by_level["Severe"], 1),
        "high_miles": round(miles_by_level["High"], 1),
        "moderate_miles": round(miles_by_level["Moderate"], 1),
        "low_miles": round(miles_by_level["Low"], 1),
        "average_risk": round(avg_risk, 2),
        "max_risk": max_risk_level,
        "has_no_travel": miles_by_level["No Travel"] > 0,
        "load_adjusted_checkpoints": load_adjusted_count,
    }


def rank_routes(routes: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """
    Rank routes according to Spotter recommendation priority:
      0. Zero 'No Travel' miles preferred over any 'No Travel' miles
      1. Fewest Severe miles
      2. Fewest High miles
      3. Lowest average risk
      4. Shortest travel time
    """
    if not routes:
        return routes

    sorted_routes = sorted(
        routes,
        key=lambda r: (
            r["risk_summary"]["no_travel_miles"],
            r["risk_summary"]["severe_miles"],
            r["risk_summary"]["high_miles"],
            r["risk_summary"]["average_risk"],
            r["duration_seconds"],
        ),
    )

    for idx, route in enumerate(sorted_routes):
        route["rank"] = idx + 1
        route["is_recommended"] = idx == 0

    best = sorted_routes[0]
    best_sum = best["risk_summary"]

    if best_sum["has_no_travel"]:
        best["recommendation_reason"] = (
            f"Lowest exposure among available routes ({best_sum['no_travel_miles']} No Travel mi, "
            f"{best_sum['severe_miles']} Severe mi). Consider delaying departure."
        )
    elif len(sorted_routes) > 1:
        runner_up = sorted_routes[1]["risk_summary"]
        if best_sum["severe_miles"] < runner_up["severe_miles"]:
            reason = (
                f"Fewest Severe miles ({best_sum['severe_miles']} mi vs {runner_up['severe_miles']} mi)"
            )
        elif best_sum["high_miles"] < runner_up["high_miles"]:
            reason = (
                f"Fewest High-risk miles ({best_sum['high_miles']} mi vs {runner_up['high_miles']} mi)"
            )
        elif best_sum["average_risk"] < runner_up["average_risk"]:
            reason = (
                f"Lowest average risk score ({best_sum['average_risk']} vs {runner_up['average_risk']})"
            )
        else:
            reason = "Shortest travel time with lowest weather risk"
        best["recommendation_reason"] = reason
    else:
        best["recommendation_reason"] = "Best available route based on weather and travel time"

    return sorted_routes
