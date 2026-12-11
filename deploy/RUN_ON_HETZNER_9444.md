Ports for this build:
- Frontend (nginx): http://77.42.28.53:9444/
- Backend (FastAPI): http://127.0.0.1:9443/api/vehicles  (local-only)

Suggested separate web root to avoid touching your current live-map deployment:
- /var/www/velocy45-9444

Quick install (server):
1) unzip to /root/VeloCY_V4_5
2) backend:
   cd /root/VeloCY_V4_5/backend && bash start.sh
3) frontend build + deploy:
   cd /root/VeloCY_V4_5/frontend && npm install && npm run build
   sudo mkdir -p /var/www/velocy45-9444
   sudo rm -rf /var/www/velocy45-9444/*
   sudo cp -r dist/* /var/www/velocy45-9444/
4) nginx:
   sudo cp deploy/nginx_velocy45_9444.conf /etc/nginx/sites-available/velocy45-9444
   sudo ln -sf /etc/nginx/sites-available/velocy45-9444 /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl reload nginx
