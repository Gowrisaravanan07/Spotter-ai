"""DRF serializers with flexible input normalization for route planning."""

from datetime import datetime, timedelta, timezone
from rest_framework import serializers


class LocationInputSerializer(serializers.Serializer):
    query = serializers.CharField(required=False, allow_blank=True)
    label = serializers.CharField(required=False, allow_blank=True)
    lat = serializers.FloatField(required=False, min_value=-90.0, max_value=90.0)
    lon = serializers.FloatField(required=False, min_value=-180.0, max_value=180.0)

    def to_internal_value(self, data):
        if isinstance(data, str):
            data = {"query": data}
        elif isinstance(data, dict) and "lng" in data and "lon" not in data:
            data = {**data, "lon": data["lng"]}
        return super().to_internal_value(data)

    def validate(self, attrs):
        has_coords = "lat" in attrs and "lon" in attrs
        has_query = bool((attrs.get("query") or "").strip())
        if not has_coords and not has_query:
            raise serializers.ValidationError(
                "Provide a location string, 'query', or 'lat' and 'lon' coordinates."
            )
        return attrs


class RoutePlanRequestSerializer(serializers.Serializer):
    origin = LocationInputSerializer()
    destination = LocationInputSerializer()
    departure_time = serializers.DateTimeField(required=False)
    load_weight_lb = serializers.FloatField(min_value=0, max_value=200000, default=0)
    sample_interval_miles = serializers.IntegerField(default=25)
    simulate_storm = serializers.BooleanField(default=False, required=False)

    def validate_sample_interval_miles(self, value: int) -> int:
        if value not in (10, 25, 50):
            raise serializers.ValidationError("sample_interval_miles must be 10, 25, or 50.")
        return value

    def validate(self, attrs):
        if "departure_time" not in attrs or attrs["departure_time"] is None:
            attrs["departure_time"] = datetime.now(timezone.utc) + timedelta(hours=1)
        return attrs
