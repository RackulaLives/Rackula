#!/usr/bin/env bash
# Check that the frontend image's nginx passes image uploads of up to 5MB (the
# API's limit) through to the API, refuses larger ones, and passes on the API's
# own refusals. Also check which requests get the write token (#3765).
#
# Runs the image with the read-only root and tmpfs sizes of docker-compose.yml:
# nginx can fail an upload by running out of temporary space as well as by its
# own size limit. A stub stands in for the API and answers with the number of
# bytes it received.
#
# Usage: FRONTEND_IMAGE=<image> bash scripts/smoke-proxy.sh
# Needs Linux (host networking), docker, curl and python3.
set -euo pipefail

: "${FRONTEND_IMAGE:?set FRONTEND_IMAGE to the image to test}"
API_PORT=13001
WEB_PORT=18080
LIMIT=$((5 * 1024 * 1024))

work="$(mktemp -d)"
container="rackula-upload-smoke-$$"
stub_pid=""
cleanup() {
  docker rm -f "$container" >/dev/null 2>&1 || true
  [ -n "$stub_pid" ] && kill "$stub_pid" 2>/dev/null || true
  rm -rf "$work"
}
trap cleanup EXIT

cat > "$work/stub.py" <<'PY'
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer

class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def reply(self, status, body):
        self.send_response(status)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
        self.wfile.flush()

    def do_POST(self):
        self.rfile.read(int(self.headers["Content-Length"]))
        self.reply(200, self.headers.get("Authorization", "none").encode())

    def do_PUT(self):
        if self.path.startswith("/layouts/"):
            return self.do_POST()
        size = int(self.headers["Content-Length"])
        if "/full/" in self.path:
            # The API refuses a full layout before reading the image. Like Bun,
            # hang up at once if asked to close, otherwise read the rest.
            self.reply(507, b"full")
            if self.headers.get("Connection", "").lower() == "close":
                self.close_connection = True
            else:
                self.rfile.read(size)
            return
        self.reply(200, str(len(self.rfile.read(size))).encode())

HTTPServer(("127.0.0.1", int(sys.argv[1])), Handler).serve_forever()
PY
python3 "$work/stub.py" "$API_PORT" 2> "$work/stub.log" &
stub_pid=$!

docker run -d --name "$container" --network host --read-only \
  --cap-drop ALL --security-opt no-new-privileges:true \
  --tmpfs /var/cache/nginx:size=10M \
  --tmpfs /var/run:size=1M \
  --tmpfs /tmp:size=5M \
  --tmpfs /etc/nginx/conf.d:size=1M,uid=101,gid=101 \
  -e API_HOST=127.0.0.1 -e API_PORT="$API_PORT" \
  -e RACKULA_LISTEN_PORT="$WEB_PORT" \
  -e API_WRITE_TOKEN=smoke-token \
  "$FRONTEND_IMAGE" >/dev/null

ready=false
for _ in $(seq 30); do
  if curl -fsS "http://127.0.0.1:${WEB_PORT}/health" >/dev/null 2>&1 &&
    (: < "/dev/tcp/127.0.0.1/${API_PORT}") 2>/dev/null; then
    ready=true
    break
  fi
  sleep 1
done
if [ "$ready" != true ]; then
  docker logs "$container"
  cat "$work/stub.log"
  echo "nginx or the stub did not start" >&2
  exit 1
fi

# Sends $1 bytes for layout $2. Prints the HTTP status, then what the server
# answered.
upload() {
  head -c "$1" /dev/zero > "$work/body"
  local status
  rm -f "$work/reply"
  status="$(curl -sS --max-time 60 -o "$work/reply" -w '%{http_code}' -X PUT \
    -H 'Content-Type: image/png' -H 'Expect:' --data-binary "@$work/body" \
    "http://127.0.0.1:${WEB_PORT}/api/assets/$2/device/front" || true)"
  echo "$status $(head -c 80 "$work/reply" 2>/dev/null | tr -d '\r\n')"
}

failed=0
for size in 1024 $((2 * 1024 * 1024)) "$LIMIT"; do
  result="$(upload "$size" layout)"
  if [ "$result" = "200 $size" ]; then
    echo "ok: $size bytes reached the API"
  else
    echo "FAIL: $size bytes, expected '200 $size', got '$result'"
    failed=1
  fi
done

# Several tries, because losing the refusal is a race.
for _ in 1 2 3 4 5; do
  result="$(upload "$LIMIT" full)"
  if [ "$result" = "507 full" ]; then
    echo "ok: the API's refusal of a large image reached the client"
  else
    echo "FAIL: refused upload, expected '507 full', got '$result'"
    failed=1
  fi
done

result="$(upload $((LIMIT + 1)) layout)"
if [ "${result%% *}" = "413" ]; then
  echo "ok: $((LIMIT + 1)) bytes refused"
else
  echo "FAIL: $((LIMIT + 1)) bytes, expected 413, got '$result'"
  failed=1
fi

# expect_auth <method> <content type> <Authorization the API should see>
expect_auth() {
  local got
  got="$(curl -sS --max-time 60 -X "$1" -H "Content-Type: $2" --data 'name: x' \
    "http://127.0.0.1:${WEB_PORT}/api/layouts/layout/snapshots" || true)"
  if [ "$got" = "$3" ]; then
    echo "ok: $1 $2 reached the API with authorization: $3"
  else
    echo "FAIL: $1 $2, expected authorization '$3', got '$got'"
    failed=1
  fi
}
expect_auth PUT text/yaml "Bearer smoke-token"
expect_auth POST text/yaml "Bearer smoke-token"
expect_auth POST "text/yaml; charset=utf-8" "Bearer smoke-token"
# Content types another site can send without a preflight.
expect_auth POST text/plain none
expect_auth POST "text/plain; x=text/yaml" none
expect_auth POST application/x-www-form-urlencoded none

if [ "$failed" -ne 0 ]; then
  docker logs "$container" 2>&1 | tail -20
  tail -20 "$work/stub.log"
fi
exit "$failed"
