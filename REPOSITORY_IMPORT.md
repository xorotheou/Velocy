# VeloCY V4.5 repository import

Source: VeloCY_V4_5-install-20260915.zip. Original frontend, backend, assets, GTFS files, tests, and deployment scripts are preserved. The outer directory was removed so project folders and CI are at the repository root.

## Data restoration

Run `python3 tools/restore_transit_data.py` before running the backend, installers, or tests. The original trip_segments.json and gtfs.sqlite3 are stored as lossless gzip files, with SHA-256 checks in tools/transit_data_manifest.json. CI restores them automatically.

## Excluded from version control

- `.runtime/backend.pid`
- `.runtime/frontend.pid`
- `.runtime/velocy45_ports.env`
- `backend/.backend.pid`
- `backend/data/app_state.sqlite3`

The state database contained zero favourites and zero alerts; the backend creates its own state database. PID and port state files are runtime-specific.

## Public repository precautions

The archive does not include an explicit project/data redistribution license. Verify permission to publish the GTFS feeds, graphics and source; prefer a private repository until verified. The included feeds are dated snapshots, not proof of current schedules. Configure production credentials separately. No native Android build is included in the original archive.

## Verification

This package is prepared for Git import, not an Android build. Original application functionality has not been re-tested.
