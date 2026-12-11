# Repository Architecture Graph

```mermaid
graph TD
  A[bus/] --> B[backend]
  A --> C[frontend]
  A --> D[deploy]
  A --> E[installer]
  A --> F[docs]
  A --> G[tests]
  B --> B1[main.py API layer]
  B --> B2[routing_agent.py planning]
  B --> B3[realtime.py GTFS-RT vehicles]
  B --> B4[data_loader.py static JSON/GTFS]
  B --> B5[persistence.py SQLite app state]
  B --> B6[data/*.json + gtfs_static/*]
  C --> C1[src/App.jsx screen orchestration]
  C --> C2[src/ui + components]
  C --> C3[src/styles.css]
  D --> D1[docker-compose + Dockerfiles]
  E --> E1[install.sh]
  E --> E2[bin/manage.sh]
  G --> G1[smoke_test.py]
  G --> G2[test_backend_contract.py]
```

## Layering

- **Presentation**: React/Vite frontend.
- **API/Service**: FastAPI endpoints in `backend/main.py`.
- **Domain logic**: `routing_agent.py`, `realtime.py`, `geo.py`.
- **Persistence**: static GTFS/JSON plus SQLite state in `backend/data/app_state.sqlite3`.
- **Deployment**: Docker, nginx, and shell installer scripts.
