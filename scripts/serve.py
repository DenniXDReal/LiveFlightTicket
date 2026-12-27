#!/usr/bin/env python3
"""
Local web server for SIA Student Flight Tracker.
Serves the static website AND provides:
  - POST /api/refresh  -> runs scripts/update_fares.py
  - POST /api/log-fare -> logs a manual KrisFlyer Student / Google Flights quote
"""

from __future__ import annotations

import functools
import json
import subprocess
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
UPDATER = ROOT / "scripts" / "update_fares.py"


class TrackerHandler(SimpleHTTPRequestHandler):
    def do_POST(self) -> None:
        if self.path == "/api/refresh":
            proc = subprocess.run(
                [sys.executable, str(UPDATER)],
                cwd=str(ROOT),
                capture_output=True,
                text=True,
                timeout=120,
            )
            self._send_json(
                200 if proc.returncode == 0 else 500,
                {
                    "ok": proc.returncode == 0,
                    "stdout": proc.stdout.strip(),
                    "stderr": proc.stderr.strip(),
                },
            )
            return

        if self.path == "/api/log-fare":
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8") or "{}")
            code = str(body.get("code", "")).strip().upper()
            price = body.get("price")
            note = str(body.get("note", "")).strip()
            if not code or not isinstance(price, (int, float)) or price <= 0:
                self._send_json(400, {"ok": False, "error": "Provide valid route code and positive SGD price."})
                return
            cmd = [sys.executable, str(UPDATER), "--set", code, str(int(round(price)))]
            if note:
                cmd.extend(["--note", note])
            proc = subprocess.run(cmd, cwd=str(ROOT), capture_output=True, text=True, timeout=30)
            self._send_json(
                200 if proc.returncode == 0 else 500,
                {
                    "ok": proc.returncode == 0,
                    "stdout": proc.stdout.strip(),
                    "stderr": proc.stderr.strip(),
                },
            )
            return

        self._send_json(404, {"ok": False, "error": "Unknown API endpoint"})

    def _send_json(self, status: int, payload: dict) -> None:
        raw = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def end_headers(self) -> None:
        if any(self.path.split("?", 1)[0].endswith(ext) for ext in (".json", ".js", ".css", ".html")) or self.path == "/":
            self.send_header("Cache-Control", "no-store")
        super().end_headers()


def main() -> None:
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    handler = functools.partial(TrackerHandler, directory=str(ROOT))
    server = ThreadingHTTPServer(("127.0.0.1", port), handler)
    print(f"SIA Student Flight Tracker running at http://localhost:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
