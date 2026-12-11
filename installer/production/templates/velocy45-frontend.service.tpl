[Unit]
Description=VeloCY V4.5 Frontend Static Server
After=velocy45-backend.service

[Service]
Type=simple
User=www-data
Group=www-data
WorkingDirectory=__APP_ROOT__/current/frontend
EnvironmentFile=__APP_ROOT__/shared/.env
Environment=VELOCY45_BACKEND_HOST=127.0.0.1
Environment=VELOCY45_BACKEND_PORT=__BACKEND_PORT__
Environment=VELOCY45_FRONTEND_HOST=127.0.0.1
Environment=VELOCY45_FRONTEND_PORT=__FRONTEND_PORT__
ExecStart=__APP_ROOT__/current/installer/bin/frontend_server.py
Restart=always
RestartSec=3
StandardOutput=append:__APP_ROOT__/shared/logs/frontend.log
StandardError=append:__APP_ROOT__/shared/logs/frontend.log

[Install]
WantedBy=multi-user.target
