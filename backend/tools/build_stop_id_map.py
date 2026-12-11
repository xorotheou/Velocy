import argparse, csv, json, os, math

def haversine_m(lat1, lon1, lat2, lon2):
    R = 6371000.0
    p1 = math.radians(lat1); p2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dphi/2)**2 + math.cos(p1)*math.cos(p2)*math.sin(dl/2)**2
    return 2*R*math.asin(math.sqrt(a))

def read_gtfs_stops(path):
    rows = []
    with open(path, newline="", encoding="utf-8-sig") as f:
        r = csv.DictReader(f)
        for row in r:
            sid = (row.get("stop_id") or "").strip()
            name = (row.get("stop_name") or "").strip()
            lat = row.get("stop_lat"); lon = row.get("stop_lon")
            if not sid or not lat or not lon:
                continue
            try:
                rows.append({"stop_id": sid, "stop_name": name, "lat": float(lat), "lon": float(lon)})
            except Exception:
                continue
    return rows

def read_canonical(path):
    data = json.load(open(path, "r", encoding="utf-8"))
    pts = []
    if isinstance(data, dict):
        # expect {id: {lat/lon...}} or {"stops":[...]} etc
        if "stops" in data and isinstance(data["stops"], list):
            for s in data["stops"]:
                sid = str(s.get("id") or s.get("stop_id") or "").strip()
                if not sid:
                    continue
                try:
                    pts.append((sid, float(s["lat"]), float(s["lon"])))
                except Exception:
                    pass
        else:
            for sid, s in data.items():
                if not isinstance(s, dict):
                    continue
                try:
                    pts.append((str(sid), float(s["lat"]), float(s["lon"])))
                except Exception:
                    pass
    elif isinstance(data, list):
        for s in data:
            try:
                sid = str(s.get("id") or s.get("stop_id") or "").strip()
                if sid:
                    pts.append((sid, float(s["lat"]), float(s["lon"])))
            except Exception:
                pass
    return pts

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--city", required=True)
    ap.add_argument("--max_m", type=float, default=120.0)
    ap.add_argument("--feeds_root", default="/app/gtfs_static/feeds")
    ap.add_argument("--canonical_json", default="/app/data/stops.json")
    ap.add_argument("--out_dir", default="/app/data")
    args = ap.parse_args()

    gtfs_path = os.path.join(args.feeds_root, args.city, "latest", "stops.txt")
    if not os.path.exists(gtfs_path):
        raise SystemExit(f"GTFS stops not found: {gtfs_path}")

    canon_path = args.canonical_json
    if not os.path.exists(canon_path):
        raise SystemExit(f"Canonical stops.json not found: {canon_path}")

    gtfs = read_gtfs_stops(gtfs_path)
    canon_pts = read_canonical(canon_path)

    mapping = {}
    audit = {"mapped": {}, "unmapped": []}

    for g in gtfs:
        best = None
        best_d = 1e18
        for cid, clat, clon in canon_pts:
            d = haversine_m(g["lat"], g["lon"], clat, clon)
            if d < best_d:
                best_d = d
                best = cid

        if best is not None and best_d <= args.max_m:
            mapping[g["stop_id"]] = best
            audit["mapped"][g["stop_id"]] = {
                "canonical_id": best,
                "distance_m": round(best_d, 2),
                "gtfs_name": g["stop_name"],
                "gtfs_lat": g["lat"],
                "gtfs_lon": g["lon"],
            }
        else:
            audit["unmapped"].append({
                "stop_id": g["stop_id"],
                "gtfs_name": g["stop_name"],
                "gtfs_lat": g["lat"],
                "gtfs_lon": g["lon"],
                "best_distance_m": round(best_d, 2) if best is not None else None,
                "best_canonical_id": best,
            })

    os.makedirs(args.out_dir, exist_ok=True)
    out_path = os.path.join(args.out_dir, f"stop_id_map_{args.city}.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump({"map": mapping, "audit": audit}, f, ensure_ascii=False, indent=2)

    print(f"[OK] city={args.city} gtfs_stops={len(gtfs)} canonical={len(canon_pts)} mapped={len(mapping)} unmapped={len(audit['unmapped'])}")
    print(f"[OK] wrote: {out_path}")

if __name__ == "__main__":
    main()
