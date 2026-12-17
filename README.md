# Spotter · Weather-Aware Truck Routing

**Live Application**: https://spotter-ai-xi-ashen.vercel.app  
**GitHub Repository**: https://github.com/Gowrisaravanan07/Spotter-ai

A full-stack **React + Django** web application that helps truck drivers and dispatchers choose the safest route based on **weather forecasts, load weight, and travel time**.

## Features

- **3 Route Options**: Fetches up to 3 distinct driving routes using OSRM (with automatic corridor-offset probing when OSRM returns fewer than 3 alternatives).
- **10 / 25 / 50 Mile Checkpoint Sampling**: Samples each route at exact distance intervals and computes each checkpoint's **Estimated Arrival Time (ETA)** using route step-level durations.
- **Weather & Load Risk Engine**: Evaluates **Open-Meteo** hourly wind, rain, and snowfall forecasts at each checkpoint's ETA against Spotter's risk thresholds and load weight escalation rules:
  - Wind ≥55 mph → **No Travel** (any load)
  - Wind 45–54 mph + Load >30,000 lb → **No Travel**
  - Wind 35–44 mph + Load >40,000 lb → **Severe**
- **Smart Route Recommendation**: Ranks routes by:
  1. Zero `No Travel` miles
  2. Fewest `Severe` miles
  3. Fewest `High` miles
  4. Lowest average risk score
  5. Shortest travel time
- **60 FPS Corridor Weather Heatmap (0–48h Slider)**: Custom HTML5 Canvas overlay on Leaflet with Play/Pause animation and metric toggles (`Risk`, `Wind`, `Rain`, `Snow`).

## Tech Stack

- **Backend**: Python, Django 6, Django REST Framework, `requests`, `whitenoise`, `gunicorn`
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS, Leaflet, Lucide Icons
- **External APIs** (zero API keys required):
  - Geocoding: Photon (Komoot) with Nominatim fallback
  - Routing: OSRM Public Driving API
  - Weather: Open-Meteo Hourly Forecast API

## Local Setup

### 1. Backend (Django)

```bash
cd backend
.\venv\Scripts\activate      # Windows (or: source venv/bin/activate on macOS/Linux)
pip install -r requirements.txt
python manage.py migrate
python manage.py runserver 8000
```

Run backend tests:

```bash
cd backend
python manage.py test
```

### 2. Frontend (React + Vite)

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api/*` requests to `http://127.0.0.1:8000`.

## Deployment Notes

- **Backend**: Set `DJANGO_SECRET_KEY`, `DJANGO_DEBUG=False`, `DJANGO_ALLOWED_HOSTS`, and `CORS_ALLOWED_ORIGINS`. Start with `gunicorn config.wsgi:application`.
- **Frontend**: Set `VITE_API_BASE_URL` to your deployed Django URL, run `npm run build`, and serve `frontend/dist/` on Vercel/Netlify/Render.
