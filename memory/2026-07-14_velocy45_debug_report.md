# DEBUG REPORT

- Symptom: VeloCY V4.5 would not stay up under the managed launcher, and the frontend production build failed on a missing logo import.
- Root cause: `backend/start.sh` assumed `.venv` was valid and launched `uvicorn` as a background child, which was fragile in this sandbox; the frontend imported `./assets/velocy-v455-logo.png` even though the repo only contains `velocy-v45-logo.png`.
- Fix: Updated `backend/start.sh` to repair the local venv when needed and `exec` `uvicorn` directly; corrected the two frontend logo imports to use the existing asset path.
- Evidence: `backend/.venv/bin/python -m pytest` passed (`6 passed`), and `npm run build` in `frontend/` completed successfully after the asset path fix.
- Regression test: Existing backend tests in `tests/test_backend_contract.py` and `tests/test_route_geometry_and_planner.py` passed unchanged. No new test file was added.
- Related: `app-monitor` PID file was stale in this session and the sandbox blocks client socket probes, so live HTTP verification from the CLI was not reliable here.
- Status: DONE_WITH_CONCERNS
