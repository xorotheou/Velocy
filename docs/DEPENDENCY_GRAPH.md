# Dependency Graph

```mermaid
graph LR
  frontend[React/Vite frontend] --> api[/api/* FastAPI]
  api --> routing[routing_agent]
  api --> realtime[realtime]
  api --> loader[data_loader]
  api --> persist[persistence/sqlite3]
  routing --> loader
  realtime --> gtfsrt[GTFS-RT + httpx]
  loader --> static[data/*.json]
  loader --> gtfs[gtfs_static/feeds/*]
```

## Runtime Dependencies

### Backend
- FastAPI
- Uvicorn
- Pydantic / pydantic-settings
- geopy
- httpx
- gtfs-realtime-bindings

### Frontend
- React
- react-dom
- react-router-dom
- leaflet
- react-leaflet
- Vite
