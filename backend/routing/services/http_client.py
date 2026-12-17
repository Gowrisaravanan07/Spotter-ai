"""Shared resilient HTTP session and Mapbox token configuration."""

from __future__ import annotations

import os
import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry


def get_mapbox_token() -> str:
    return os.environ.get("MAPBOX_ACCESS_TOKEN", "").strip()


def build_session(total_retries: int = 2, backoff_factor: float = 0.4) -> requests.Session:
    session = requests.Session()
    retry = Retry(
        total=total_retries,
        read=total_retries,
        connect=total_retries,
        backoff_factor=backoff_factor,
        status_forcelist=(429, 500, 502, 503, 504),
        allowed_methods=("GET", "POST"),
    )
    adapter = HTTPAdapter(max_retries=retry)
    session.mount("https://", adapter)
    session.mount("http://", adapter)
    return session


HTTP_SESSION = build_session()
