# Velocy — VeloCY V4.5 Android migration

**Import status: partial.** The original architecture and feature-status documents are committed. The source archive, frontend, backend, assets and transport datasets have not yet been transferred to GitHub. Do not treat this repository as a complete application or start an Android migration from this partial snapshot.

## Next step

Import the prepared `Velocy-repository-import.zip` into the repository root, replacing this temporary README with the source README. The package includes a restoration tool for the two compressed datasets. Run `python3 tools/restore_transit_data.py` after import before backend tests or installers. Commit the imported source, verify the file inventory, and run tests before starting the Android migration.

The repository is public. Review redistribution permission for the included source, graphics and transport data before publishing them.

## Original documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Feature status](docs/FEATURE_STATUS.md)
