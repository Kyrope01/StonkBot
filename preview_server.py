#!/usr/bin/env python3
"""Serve the StonkBot frontend and proxy its /api routes to the local backend.

For an Arena preview, the browser can reach this server but cannot reach the
sandbox's 127.0.0.1 directly. The frontend uses same-origin /api URLs on Arena,
and this server forwards those requests to the private backend listener.
"""

import argparse
import json
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


class PreviewHandler(SimpleHTTPRequestHandler):
    def _is_api(self):
        return self.path == "/api" or self.path.startswith("/api/")

    def _proxy_api(self):
        length = int(self.headers.get("Content-Length", "0") or 0)
        body = self.rfile.read(length) if length else None
        headers = {}
        for name in ("Content-Type", "Accept"):
            if self.headers.get(name):
                headers[name] = self.headers[name]

        url = self.server.backend_url + self.path
        request = Request(url, data=body, headers=headers, method=self.command)
        try:
            with urlopen(request, timeout=90) as response:
                status = response.status
                payload = response.read()
                content_type = response.headers.get("Content-Type", "application/json")
        except HTTPError as error:
            status = error.code
            payload = error.read()
            content_type = error.headers.get("Content-Type", "application/json")
        except (URLError, TimeoutError, OSError) as error:
            status = 502
            payload = json.dumps({"ok": False, "error": str(error)}).encode("utf-8")
            content_type = "application/json; charset=utf-8"

        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(payload)

    def do_GET(self):
        if self._is_api():
            self._proxy_api()
        else:
            super().do_GET()

    def do_HEAD(self):
        if self._is_api():
            self._proxy_api()
        else:
            super().do_HEAD()

    def do_POST(self):
        if self._is_api():
            self._proxy_api()
        else:
            self.send_error(405, "POST is only supported for /api routes")

    def log_message(self, fmt, *args):
        print("[preview] " + fmt % args, flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="127.0.0.1", help="bind address (use 0.0.0.0 for Arena)")
    parser.add_argument("--port", type=int, default=8080)
    parser.add_argument("--backend-url", default="http://127.0.0.1:8000")
    args = parser.parse_args()

    root = Path(__file__).resolve().parent
    handler = partial(PreviewHandler, directory=str(root))
    server = ThreadingHTTPServer((args.host, args.port), handler)
    server.backend_url = args.backend_url.rstrip("/")
    print("StonkBot preview on http://%s:%d" % (args.host, args.port), flush=True)
    print("  /api/* -> %s" % server.backend_url, flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
