[Unit]
Description=VeloCY V4.5 FastAPI Backend
After=network.target

[Service]
Type=simple
User=www-data
Group=www-data
WorkingDirectory=__APP_ROOT__/current/backend
EnvironmentFile=__APP_ROOT__/shared/.env
Environment=PORT=__BACKEND_PORT__
Environment=HOST=__HOST__
Environment=VELOCY45_DATA_DIR=__APP_ROOT__/shared/data
ExecStart=__APP_ROOT__/current/backend/.venv/bin/uvicorn main:app --host __HOST__ --port __BACKEND_PORT__
Restart=always
RestartSec=3
StandardOutput=append:__APP_ROOT__/shared/logs/backend.log
StandardError=append:__APP_ROOT__/shared/logs/backend.log

[Install]
WantedBy=multi-user.target
