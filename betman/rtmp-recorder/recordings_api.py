#!/usr/bin/env python3
"""
Recordings Manager — small HTTP API for browsing & deleting recording files.
Runs alongside nginx (nginx serves /recordings for playback,
this serves the delete API on a separate port).

Usage:
  python3 recordings_api.py --port 8090 --dir /recordings
"""

import os
import json
import argparse
from pathlib import Path
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import urlparse, unquote

try:
    import redis as redis_lib
except ImportError:
    redis_lib = None

# ── Redis cache (optional — falls back to no caching if unavailable) ──
REDIS_HOST = os.environ.get("REDIS_HOST", "127.0.0.1")
REDIS_PORT = int(os.environ.get("REDIS_PORT", "6379"))
LIST_CACHE_TTL  = 10   # seconds — file listing per table
USAGE_CACHE_TTL = 5    # seconds — disk usage walk is the expensive one

_redis = None
if redis_lib:
    try:
        _redis = redis_lib.Redis(host=REDIS_HOST, port=REDIS_PORT, decode_responses=True, socket_connect_timeout=1)
        _redis.ping()
        print(f"[redis] connected → {REDIS_HOST}:{REDIS_PORT}")
    except Exception as e:
        print(f"[redis] unavailable, running without cache: {e}")
        _redis = None


def cache_get(key):
    if not _redis:
        return None
    try:
        val = _redis.get(key)
        return json.loads(val) if val else None
    except Exception:
        return None


def cache_set(key, value, ttl):
    if not _redis:
        return
    try:
        _redis.set(key, json.dumps(value), ex=ttl)
    except Exception:
        pass


def cache_invalidate(*keys):
    if not _redis:
        return
    try:
        if keys:
            _redis.delete(*keys)
    except Exception:
        pass


class RecordingsHandler(BaseHTTPRequestHandler):

    def log_message(self, fmt, *args):
        pass

    def _json(self, payload, status=200):
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self._json({"ok": True})

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/api/list":
            self.list_files()
        elif path == "/api/usage":
            self.disk_usage()
        else:
            self.send_error(404)

    def do_DELETE(self):
        path = urlparse(self.path).path
        if path.startswith("/api/file/"):
            self.delete_file(path)
        elif path.startswith("/api/folder/"):
            self.delete_folder(path)
        else:
            self.send_error(404)

    # ── List files for a table key ──
    def list_files(self):
        qs = urlparse(self.path).query
        params = dict(p.split("=") for p in qs.split("&") if "=" in p)
        key = unquote(params.get("key", ""))

        base = Path(self.server.rec_dir)
        target = (base / key).resolve()

        # Prevent path traversal
        if not str(target).startswith(str(base.resolve())):
            self._json({"error": "invalid key"}, 400); return

        cache_key = f"list:{key}"
        cached = cache_get(cache_key)
        if cached is not None:
            self._json(cached)
            return

        if not target.exists():
            result = {"files": []}
            cache_set(cache_key, result, LIST_CACHE_TTL)
            self._json(result); return

        files = []
        for f in sorted(target.glob("*.mp4"), reverse=True):
            files.append({
                "name": f.name,
                "size": f.stat().st_size,
                "size_mb": round(f.stat().st_size / (1024*1024), 1),
                "mtime": f.stat().st_mtime,
            })
        result = {"files": files}
        cache_set(cache_key, result, LIST_CACHE_TTL)
        self._json(result)

    # ── Disk usage summary ──
    def disk_usage(self):
        cache_key = "usage"
        cached = cache_get(cache_key)
        if cached is not None:
            self._json(cached)
            return

        base = Path(self.server.rec_dir)
        total_size = 0
        per_table = {}
        if base.exists():
            for table_dir in base.iterdir():
                if table_dir.is_dir():
                    size = sum(f.stat().st_size for f in table_dir.glob("*.mp4"))
                    per_table[table_dir.name] = round(size / (1024*1024*1024), 2)
                    total_size += size

        st = os.statvfs(str(base) if base.exists() else "/")
        disk_total = st.f_blocks * st.f_frsize
        disk_free  = st.f_bavail * st.f_frsize

        result = {
            "total_recordings_gb": round(total_size / (1024*1024*1024), 2),
            "per_table_gb": per_table,
            "disk_total_gb": round(disk_total / (1024*1024*1024), 1),
            "disk_free_gb": round(disk_free / (1024*1024*1024), 1),
        }
        cache_set(cache_key, result, USAGE_CACHE_TTL)
        self._json(result)

    # ── Delete single file ──
    def delete_file(self, path):
        # /api/file/<key>/<filename>
        rel = unquote(path[len("/api/file/"):])
        base = Path(self.server.rec_dir)
        target = (base / rel).resolve()

        if not str(target).startswith(str(base.resolve())):
            self._json({"ok": False, "error": "invalid path"}, 400); return
        if not target.exists() or not target.is_file():
            self._json({"ok": False, "error": "file not found"}, 404); return
        if target.suffix != ".mp4":
            self._json({"ok": False, "error": "only .mp4 files can be deleted"}, 400); return

        try:
            target.unlink()
            # rel = "<key>/<filename>" — derive the table key to invalidate just that list cache
            table_key = rel.split("/", 1)[0]
            cache_invalidate(f"list:{table_key}", "usage")
            self._json({"ok": True, "deleted": rel})
        except Exception as e:
            self._json({"ok": False, "error": str(e)}, 500)

    # ── Delete all files in a table folder ──
    def delete_folder(self, path):
        # /api/folder/<key>
        key = unquote(path[len("/api/folder/"):])
        base = Path(self.server.rec_dir)
        target = (base / key).resolve()

        if not str(target).startswith(str(base.resolve())):
            self._json({"ok": False, "error": "invalid path"}, 400); return
        if not target.exists() or not target.is_dir():
            self._json({"ok": False, "error": "folder not found"}, 404); return

        deleted = 0
        for f in target.glob("*.mp4"):
            try:
                f.unlink()
                deleted += 1
            except Exception:
                pass

        cache_invalidate(f"list:{key}", "usage")
        self._json({"ok": True, "deleted_count": deleted})


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8090)
    parser.add_argument("--dir", default="/recordings")
    args = parser.parse_args()

    server = HTTPServer(("0.0.0.0", args.port), RecordingsHandler)
    server.rec_dir = args.dir
    print(f"Recordings API → http://0.0.0.0:{args.port} (dir: {args.dir})")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
