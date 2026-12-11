"""Restore the original large data files and verify their SHA-256 digests."""
import gzip, hashlib, json, shutil
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
manifest = json.loads((ROOT / 'tools/transit_data_manifest.json').read_text())
for name, meta in manifest.items():
    target = ROOT / name
    with gzip.open(str(target) + '.gz', 'rb') as src, target.with_suffix(target.suffix + '.tmp').open('wb') as dst:
        shutil.copyfileobj(src, dst)
    temp = target.with_suffix(target.suffix + '.tmp')
    with temp.open('rb') as fh:
        digest = hashlib.file_digest(fh, 'sha256').hexdigest()
    if digest != meta['sha256'] or temp.stat().st_size != meta['bytes']:
        temp.unlink()
        raise ValueError(f'Corrupt dataset: {name}')
    temp.replace(target)
    print(f'Restored {name}')
