#!/usr/bin/env bash
# Check that the frontend image's nginx passes image uploads of up to 5MB (the
# API's limit) through to the API, and refuses larger ones (#3765).
#
# Runs the image with the read-only root and tmpfs sizes of docker-compose.yml:
# nginx can fail an upload by running out of temporary space as well as by its
# own size limit. A stub stands in for the API and answers with the number of
# bytes it received.
#
# Usage: FRONTEND_IMAGE=<image> bash scripts/smoke-upload-size.sh
# Needs Linux (host networking), docker, curl and python3.
set -euo pipefail

: "${FRONTEND_IMAGE:?set FRONTEND_IMAGE to the image to test}"
API_PORT=13001
WEB_PORT=18080
LIMIT=$((5 * 1024 * 1024))

work="$(mktemp -d)"
container=""
stub_pid=""
cleanup() {
  [ -n "$container" ] && docker rm -f "$container" >/dev/null 2>&1 || true
  [ -n "$stub_pid" ] && kill "$stub_pid" 2>/dev/null || true
  rm -rf "$work"
}
trap cleanup EXIT

cat > "$work/stub.py" <<'PY'
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer

class Handler(BaseHTTPRequestHandler):
    def do_PUT(self):
        body = self.rfile.read(int(self.headers["Content-Length"]))
        reply = str(len(body)).encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(reply)))
        self.end_headers()
        self.wfile.write(reply)

HTTPServer(("127.0.0.1", int(sys.argv[1])), Handler).serve_forever()
PY
python3 "$work/stub.py" "$API_PORT" 2>/dev/null &
stub_pid=$!

container="$(docker run -d --network host --read-only \
  --cap-drop ALL --security-opt no-new-privileges:true \
  --tmpfs /var/cache/nginx:size=10M \
  --tmpfs /var/run:size=1M \
  --tmpfs /tmp:size=5M \
  --tmpfs /etc/nginx/conf.d:size=1M,uid=101,gid=101 \
  -e API_HOST=127.0.0.1 -e API_PORT="$API_PORT" \
  -e RACKULA_LISTEN_PORT="$WEB_PORT" \
  "$FRONTEND_IMAGE")"

ready=false
for _ in $(seq 30); do
  if curl -fsS "http://127.0.0.1:${WEB_PORT}/health" >/dev/null 2>&1; then
    ready=true
    break
  fi
  sleep 1
done
if [ "$ready" != true ]; then
  docker logs "$container"
  echo "nginx did not start" >&2
  exit 1
fi

# Sends $1 bytes. Prints the HTTP status, then what the server answered.
upload() {
  head -c "$1" /dev/zero > "$work/body"
  local status
  status="$(curl -sS -o "$work/reply" -w '%{http_code}' -X PUT \
    -H 'Content-Type: image/png' -H 'Expect:' --data-binary "@$work/body" \
    "http://127.0.0.1:${WEB_PORT}/api/assets/layout/device/front" || true)"
  echo "$status $(head -c 80 "$work/reply" 2>/dev/null | tr -d '\r\n')"
}

failed=0
for size in 1024 $((2 * 1024 * 1024)) "$LIMIT"; do
  result="$(upload "$size")"
  if [ "$result" = "200 $size" ]; then
    echo "ok: $size bytes reached the API"
  else
    echo "FAIL: $size bytes, expected '200 $size', got '$result'"
    failed=1
  fi
done

result="$(upload $((LIMIT + 1)))"
if [ "${result%% *}" = "413" ]; then
  echo "ok: $((LIMIT + 1)) bytes refused"
else
  echo "FAIL: $((LIMIT + 1)) bytes, expected 413, got '$result'"
  failed=1
fi

if [ "$failed" -ne 0 ]; then
  docker logs "$container" 2>&1 | tail -20
fi
exit "$failed"
