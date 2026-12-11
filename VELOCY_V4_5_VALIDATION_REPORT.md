# VeloCY V4.5 validation report

Validation performed in the build environment before packaging.

## Identity separation

- Root folder: `VeloCY_V4_5/`
- Frontend package name: `velocy45-frontend`
- Frontend package version: `4.0.0`
- Runtime/browser storage keys: `velocy45:*`
- Desktop shortcut name: `velocy45.desktop`
- Local service/process naming: `velocy45-*`
- Port allocator script: `installer/bin/velocy45_ports.sh`
- Preferred backend/frontend ports: `9443` / `9444`
- Permanent port file generated at runtime: `.runtime/velocy45_ports.env`

## Branding

- Added official selected VeloCY bus/sun/road logo at `frontend/src/assets/velocy-v455-logo.png`.
- Updated app header branding to use the selected logo.
- Updated bottom navigation to the clean five-tab layout:
  - Home
  - Plan Trip
  - Routes
  - Live Map
  - Favorites
- Applied V4 colour palette:
  - deep navy
  - cyan/turquoise
  - lime green
  - sun yellow
  - white/light glass cards

## Checks run

```bash
cd frontend
npm ci
npm run build
```

Result: passed.

```bash
python3 -m pytest tests/test_backend_contract.py -q
```

Result: 2 passed.

```bash
bash installer/bin/manage.sh start
bash installer/bin/manage.sh stop
```

Result: local lifecycle passed. Backend and frontend started on the permanent VeloCY V4.5 ports `9443` and `9444`, then stopped cleanly.
