# VeloCY V4.5 Fresh Independent Installation Notes

This bundle installs as **VeloCY V4.5**, not as VeloCY 1, VeloCY 2, BusCy, or any older app.

## Independence guarantees

- Root folder: `VeloCY_V4_5/`
- Frontend package name: `velocy45-frontend`
- Desktop shortcut: `~/.local/share/applications/velocy45.desktop`
- Runtime folder: `VeloCY_V4_5/.runtime/`
- Browser storage namespace: `velocy45:*`
- Local manager script: `installer/bin/manage.sh`
- Production app root: `/opt/velocy45`
- Production service names:
  - `velocy45-backend.service`
  - `velocy45-frontend.service`
  - `velocy45-healthcheck.service`
  - `velocy45-healthcheck.timer`
- Production nginx site: `velocy45.conf`

## Permanent unique port allocation

VeloCY V4.5 does **not** blindly reuse VeloCY 2 ports. On first install/start it checks local ports and writes a permanent pair to:

```text
.runtime/velocy45_ports.env
```

Default preferred pair:

```text
Backend:  9443
Frontend: 9444
```

If either port is busy, the allocator scans upward through the reserved v.3 range and saves the first free pair. Once saved, the app keeps using the same pair. This keeps the installation predictable while avoiding clashes with older apps.

The allocator deliberately avoids known occupied/project ports from previous VeloCY/server work, including `9141`, `9142`, `9121`, `9122`, `8083`, `3000`, `5174`, `8001`, `11434`, and others.

Check the assigned ports with:

```bash
bash installer/bin/manage.sh ports
```

## Install

```bash
cd VeloCY_V4_5
bash installer/install.sh
bash installer/bin/manage.sh start
```

Then open the frontend URL printed by the manager, normally:

```text
http://127.0.0.1:9444
```

## Stop / restart

```bash
bash installer/bin/manage.sh stop
bash installer/bin/manage.sh restart
bash installer/bin/manage.sh status
```

## Reassign ports later

Only do this if you intentionally want a new permanent pair:

```bash
bash installer/bin/manage.sh stop
rm -f .runtime/velocy45_ports.env
bash installer/bin/manage.sh start
```
