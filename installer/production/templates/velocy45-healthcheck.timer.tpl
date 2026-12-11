[Unit]
Description=Run VeloCY V4.5 healthchecks every 5 minutes

[Timer]
OnBootSec=2min
OnUnitActiveSec=5min
Unit=velocy45-healthcheck.service

[Install]
WantedBy=timers.target
