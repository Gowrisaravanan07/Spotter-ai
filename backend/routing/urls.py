"""URL routing for the routing app."""

from django.urls import path

from . import views

urlpatterns = [
    path("health/", views.health_check, name="health-check"),
    path("geocode/", views.geocode_search, name="geocode-search"),
    path("plan-route/", views.plan_route, name="plan-route"),
]
