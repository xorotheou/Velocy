#!/usr/bin/env python3
from __future__ import annotations

import http.client
import mimetypes
import os
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[2]
DIST_DIR = ROOT / 'frontend' / 'dist'
BACKEND_HOST = os.environ.get('VELOCY45_BACKEND_HOST', '127.0.0.1')
BACKEND_PORT = int(os.environ.get('VELOCY45_BACKEND_PORT', '9443'))
FRONTEND_PORT = int(os.environ.get('VELOCY45_FRONTEND_PORT', '9444'))


class VeloCY_V4_5Handler(SimpleHTTPRequestHandler):
    def translate_path(self, path: str) -> str:
        split = urlsplit(path)
        rel = split.path.lstrip('/')
        return str(DIST_DIR / rel)

    def log_message(self, format: str, *args):
        super().log_message(format, *args)

    def _proxy_to_backend(self):
        length = int(self.headers.get('Content-Length', '0') or 0)
        body = self.rfile.read(length) if length else None
        conn = http.client.HTTPConnection(BACKEND_HOST, BACKEND_PORT, timeout=60)
        try:
            path = self.path
            headers = {k: v for k, v in self.headers.items() if k.lower() not in {'host', 'connection', 'content-length'}}
            conn.request(self.command, path, body=body, headers=headers)
            resp = conn.getresponse()
            payload = resp.read()
            self.send_response(resp.status)
            for k, v in resp.getheaders():
                lk = k.lower()
                if lk in {'transfer-encoding', 'connection', 'server', 'date'}:
                    continue
                self.send_header(k, v)
            self.send_header('Content-Length', str(len(payload)))
            self.end_headers()
            if payload:
                self.wfile.write(payload)
        finally:
            conn.close()

    def do_GET(self):
        if self.path.startswith('/api/') or self.path == '/api':
            return self._proxy_to_backend()

        requested = Path(self.translate_path(self.path))
        if requested.is_dir():
            requested = requested / 'index.html'

        if requested.exists() and requested.is_file():
            return super().do_GET()

        index_file = DIST_DIR / 'index.html'
        if index_file.exists():
            data = index_file.read_bytes()
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return

        self.send_error(404, 'Frontend build not found')

    def do_POST(self):
        if self.path.startswith('/api/') or self.path == '/api':
            return self._proxy_to_backend()
        self.send_error(405, 'Method not allowed')

    def do_PUT(self):
        if self.path.startswith('/api/') or self.path == '/api':
            return self._proxy_to_backend()
        self.send_error(405, 'Method not allowed')

    def do_DELETE(self):
        if self.path.startswith('/api/') or self.path == '/api':
            return self._proxy_to_backend()
        self.send_error(405, 'Method not allowed')

    def do_OPTIONS(self):
        if self.path.startswith('/api/') or self.path == '/api':
            return self._proxy_to_backend()
        self.send_response(204)
        self.send_header('Allow', 'GET, HEAD, OPTIONS')
        self.end_headers()


if __name__ == '__main__':
    if not DIST_DIR.exists():
        raise SystemExit(f'Frontend dist directory missing: {DIST_DIR}')
    bind_host = os.environ.get('VELOCY45_FRONTEND_HOST', '0.0.0.0')
    server = ThreadingHTTPServer((bind_host, FRONTEND_PORT), VeloCY_V4_5Handler)
    print(f'VeloCY V4.5 frontend server listening on http://{bind_host}:{FRONTEND_PORT} -> {DIST_DIR} ; proxy /api to http://{BACKEND_HOST}:{BACKEND_PORT}')
    server.serve_forever()
