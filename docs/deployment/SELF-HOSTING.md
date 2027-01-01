# Self-Hosting Guide

Deploy Rackula with server-side persistence so your layouts sync across browsers and devices.

---

## Quick Start

### Option 1: With Persistence (Recommended)

```bash
# Download the compose file
mkdir rackula && cd rackula
curl -fsSL https://raw.githubusercontent.com/RackulaLives/Rackula/main/deploy/docker-compose.persist.yml -o docker-compose.yml

# Set up data directory (API runs as UID 1001)
mkdir -p data && sudo chown 1001:1001 data

# Start Rackula
docker compose up -d
```

Open <http://localhost:8080> - your layouts now save to `./data/`.

### Option 2: Without Persistence

If you just want to try Rackula (layouts stored in browser only):

```bash
docker run -d -p 8080:8080 ghcr.io/rackulalives/rackula:latest
```

### Desktop App

If you only use Rackula on one computer, the [desktop app](../../README.md#desktop-app) needs no Docker and no server. Its data folder has the same format as `/data`, so you can copy layout folders between the two. On the server, they must be owned by UID 1001. Do not let the app and a server write to the same folder at the same time.

---

## What You Get

- **Layouts saved as YAML** in per-layout folders under `./data/`
- **Access from any browser** on your network
- **Optional write-route token auth** for `PUT`/`DELETE` API routes
- **Custom device images** stored as files on disk under each layout folder in `assets/{deviceId}/{face}.{ext}`, not embedded in the YAML

**Architecture:**

```text
Browser → nginx (port 8080) → serves SPA
                            → proxies /api/* to API
         API (port 3001)    → reads/writes YAML to data directory
```

---

## Customization

### Change Ports

```bash
RACKULA_PORT=3000 RACKULA_API_PORT=4000 docker compose up -d
```

### Different Data Directory

Edit `docker-compose.yml`:

```yaml
volumes:
  - /path/to/your/data:/data
```

Ensure the directory is owned by UID 1001: `sudo chown 1001:1001 /path/to/your/data`

### Reverse Proxy (Traefik)

For OIDC authentication behind Traefik, you must also set `RACKULA_TRUST_PROXY=1` and `RACKULA_BASE_URL`. See the [Reverse Proxy Configuration](AUTHENTICATION.md#reverse-proxy-configuration-caddy--traefik) section in the Authentication Guide for complete Caddy and Traefik examples with header forwarding.

```yaml
services:
  rackula:
    labels:
      - "traefik.enable=true"
      - "traefik.http.routers.rackula.rule=Host(`rack.example.com`)"
      - "traefik.http.services.rackula.loadbalancer.server.port=8080"
    environment:
      - RACKULA_TRUST_PROXY=1
      - RACKULA_BASE_URL=https://rack.example.com
    expose:
      - "8080" # Don't bind to host port
```

### Kubernetes

Rackula's nginx config defers DNS resolution to request time using nginx's `resolver` directive. Two settings need adjustment for Kubernetes:

1. **`NGINX_RESOLVER`**: Set to your cluster DNS IP (check with `kubectl get svc -n kube-system kube-dns -o jsonpath='{.spec.clusterIP}'`)
2. **`API_HOST`**: Must be a FQDN because nginx's resolver doesn't use search domains (e.g., `rackula-api.default.svc.cluster.local`)

Example pod environment:

```yaml
env:
  - name: NGINX_RESOLVER
    value: "10.96.0.10" # Your cluster DNS IP
  - name: API_HOST
    value: "rackula-api.default.svc.cluster.local"
  - name: API_PORT
    value: "3001"
```

**Troubleshooting:** If you see `send() failed (111: Connection refused) while resolving` in nginx logs, your `NGINX_RESOLVER` value is wrong. Check `kubectl logs <pod>` for the startup line showing the configured resolver.

### Add Authentication

Rackula supports three auth modes:

- **`none`** (default): no auth gate, best for local/trusted networks only
- **`local`**: built-in username/password auth with Argon2id hashing (no external provider needed)
- **`oidc`**: delegate authentication to an OpenID Connect provider (Authelia, Authentik, Keycloak, etc.)

Set `RACKULA_AUTH_MODE` and `RACKULA_AUTH_SESSION_SECRET` in your `.env` file. See the [Authentication Guide](AUTHENTICATION.md) for full configuration.

For reverse-proxy-based auth (outside the built-in modes):

- **Basic auth** via Traefik/Caddy/nginx
- **OAuth/OIDC** with Authelia or Authentik
- **VPN** with Tailscale or WireGuard
- **Write-route token auth** with `RACKULA_API_WRITE_TOKEN` for API `PUT`/`DELETE`

For a copy-pastable hardening path with Docker + NGINX (UI and API protection, deny-by-default route allowlist, Docker secrets, and API rate limits), use the stop-gap section below.

#### Read access in write-token-only mode

A write token (`RACKULA_API_WRITE_TOKEN`) gates only the write methods (`POST`, `PUT`, `DELETE`). It does not gate reads. In the common homelab config where a write token is set but `RACKULA_AUTH_MODE` is unset, `GET /layouts` and `GET /assets` are unauthenticated: anyone who can reach the API and supplies a valid layout UUID and device UUID can read your layouts and your custom device images. Asset reads inherit the same posture as layout reads here, so this is the existing behaviour for read access, not a new gap, and there is no separate read token.

To gate reads, set `RACKULA_AUTH_MODE` to `local` or `oidc`. The session gate then covers `GET` requests too, so reads require a logged-in session. Enabling `RACKULA_AUTH_MODE` is the way to require auth for reading layouts and assets.

Served assets carry `X-Content-Type-Options: nosniff` from both the API and the nginx edge, so a polyglot image cannot be MIME-sniffed into active content even when reads are open.

---

## Custom device image storage

In server-side persistence mode, custom device images live as files on disk, not embedded in the layout YAML. This keeps image-heavy layouts under the 1MB layout-body cap (see [Size limits](#size-limits) below) and lets the API serve each image directly.

### Three `assets/` shapes

The string `assets/` appears in three different contexts with three different layouts. They are not interchangeable. Know which one you are looking at:

| Context | Path shape | Folder key | Image bytes |
| --- | --- | --- | --- |
| Server API on disk | `assets/{deviceId}/{face}.{ext}` or `assets/{device_type-slug}/{face}.{ext}` | per-placement device UUID, or the custom device-type slug | a file per face |
| Browser ZIP export (`.Rackula.zip`) | `assets/{device_type-slug}/{deviceId}-{face}.{ext}` | device-type slug | a file per face, named with the placement UUID |
| Browser `.rackula.yaml` | no `assets/` folder | not applicable | embedded as base64 in the YAML |

The server on-disk shape and the browser ZIP shape differ by design: the on-disk folder is keyed by the placement's device UUID (or, for an image attached to a custom device type, by the device-type slug), while the ZIP groups images under the device-type slug and carries the placement UUID in the filename. The browser `.rackula.yaml` single-file save embeds images as base64 data URIs and has no `assets/` folder at all; this is unchanged.

### When `assets/` appears (migrate on next save)

A layout written by an earlier server-mode release may still carry its images embedded in the YAML. Those images move to disk on the next save of that layout, not when you open it. So `assets/` appears after you next save a layout that had embedded images; reopening a layout read-only does not create it. The embedded copy continues to load until that save happens.

### Size limits

Three separate caps apply. They are distinct and enforced independently:

| Limit | Default | Override | Response when exceeded |
| --- | --- | --- | --- |
| Per-asset image size | 5MB | `MAX_ASSET_SIZE` (bytes) | HTTP 413 |
| Per-layout asset count | 50 | `RACKULA_MAX_ASSETS_PER_LAYOUT` (`0` for unlimited) | HTTP 507 |
| Per-layout YAML body size | 1MB | not configurable | HTTP 413 |

Moving images to disk is what keeps the layout YAML under the 1MB body cap: the YAML stores only the structure and references, while the image bytes count against the per-asset and per-layout asset limits instead.

### Type safety for served images

Custom images are accepted only when their leading bytes sniff to PNG, JPEG, or WebP, regardless of the declared content type. SVG and other formats are rejected. Served images rely on this byte allowlist plus the `nosniff` header described under [Read access in write-token-only mode](#read-access-in-write-token-only-mode) for type safety; they are not gated by a Content-Security-Policy.

### Snapshots are structure only

Server-mode keeps a per-layout snapshot before an overwrite that conflicts with a copy changed elsewhere (see [Upgrading an existing deployment](#upgrading-an-existing-deployment)). A snapshot captures the layout YAML, that is, its structure, only. Image bytes are not copied into the snapshot. Restoring an older snapshot therefore pairs the older structure with the current on-disk assets: if an image was replaced since the snapshot, you get the current image, and if it was deleted, that face shows as missing. Restoring does not bring back the image as it was at snapshot time. Snapshots taken by an earlier release that still embed images continue to load via the backward-compatible decoder, so older snapshots are not lost.

---

## Upgrading an existing deployment

Your layouts live in the `/data` volume and are not touched by pulling a new image. Pulling new images is safe on its own; the risk is the first save after a format-changing upgrade, which rewrites the file in the new format.

Back up `/data` before every upgrade. This is required, not optional.

1. Back up the data directory: `cp -a data data.bak` (or snapshot the volume). Do this while the stack is stopped, or right before you upgrade.
2. Pull the new images: `docker compose pull`.
3. Recreate the containers: `docker compose up -d`.

Layouts written by the previous release load as-is. If a release migrates the data format, the migration runs on load and the upgraded layout is written back on your next save. That rewrite is one-way: once a layout is saved in the new format, the previous on-disk copy is gone. The server keeps per-layout snapshots, but only when a save conflicts with a copy changed elsewhere, so a routine migrating save is not snapshotted. Your `data.bak` is the reliable way back. Keep the directory owned by uid 1001 (`sudo chown -R 1001:1001 data`).

### Trying unreleased changes (`:main`)

`ghcr.io/rackulalives/rackula:main` and `ghcr.io/rackulalives/rackula-api:main` are rebuilt from the `main` branch, for amd64 and arm64, whenever a merge changes the app. They pass PR CI but skip the release gates (the LXC install test and the release image scan). Use them to try a fix before it ships, not for a deployment you rely on. Stay on `:latest` or a version tag for that.

To switch, point both `image:` lines in your `docker-compose.yml` at the `:main` tags, then pull and recreate as above:

```yaml
image: ghcr.io/rackulalives/rackula:main
image: ghcr.io/rackulalives/rackula-api:main
```

There is no `:main` build of `:persist`. It is the same frontend image, so `rackula:main` covers both. A `:main` image reports the `package.json` version on `main`, which is normally the latest release even though the image itself is unreleased; the `commit` field in `/version.json` identifies the build. Back up `/data` first, as for any upgrade: `main` can carry a data-format change that has not been released yet.

---

## Stop-Gap Authentication Hardening (Docker + NGINX)

This section adds an interim authentication layer for self-hosted Rackula using Docker and NGINX. It is designed for internal deployments that need immediate protection while first-class app auth is in progress.

Tracking:

- Epic: <https://github.com/RackulaLives/Rackula/issues/1095>
- Long-term auth docs plan: <https://github.com/RackulaLives/Rackula/issues/1107>

> This is a stop-gap, not a replacement for built-in Rackula authentication and authorization.

### Best-Practice Baseline Used Here

This guide aligns with current public guidance:

- Basic auth must run over TLS for any non-trusted network path (RFC 7617, OWASP Web Service Security Cheat Sheet).
- Deny by default on protected resources and explicitly allow required API routes (OWASP Top 10 2025 A01).
- Protect both frontend and API paths to avoid "front door locked, API open" misconfigurations.
- No trusted-IP auth bypass to avoid accidental anonymous access paths (`satisfy all` behavior).
- Use Docker secrets for credentials instead of environment variables (Docker docs).
- Add API rate limiting at the proxy to reduce abuse impact (NGINX `limit_req`, OWASP API4:2023).

This section's defaults:

- Protect both `/` and `/api/*`.
- Block all anonymous API access (read and write).
- Do not use trusted-IP password bypass.
- Store credentials using Docker secrets.
- Apply rate limits on allowed API routes.

### Required Warnings and Caveats

- Rackula has built-in auth modes (`none`, `local`, `oidc`) configured at runtime. This stop-gap section is for deployments not using those modes or needing additional defense-in-depth.
- If you protect `/` but leave API routes or API ports exposed, anonymous clients can still read or mutate data (unless a built-in auth mode is enabled).
- HTTP Basic credentials are reused on requests and can be recovered if traffic is intercepted. Use TLS unless strictly LAN-only and trusted.
- Shared credentials are operationally risky. Rotate them often and immediately on staff/team changes.

### Target Architecture

```text
Browser
  -> auth-proxy (NGINX, Basic auth, rate limit, route allowlist)
    -> rackula (frontend + internal /api proxy)
      -> rackula-api (persistence API)
```

Hardening goal:

- Only `auth-proxy` is published to host ports.
- `rackula` and `rackula-api` are internal-only via Docker networking (`expose`, not `ports`).

### Copy-Paste Example

#### 1) Prepare files and credentials

Install `htpasswd` tooling (`apache2-utils` on Debian/Ubuntu or `httpd-tools` on RHEL/Fedora), then:

```bash
mkdir -p rackula-auth/nginx rackula-auth/secrets rackula-auth/data
cd rackula-auth

# Create bcrypt-protected credential file
htpasswd -cB -C 12 ./secrets/rackula.htpasswd rackula-admin
chmod 600 ./secrets/rackula.htpasswd

# API container writes data as UID 1001
sudo chown 1001:1001 ./data
```

#### 2) `docker-compose.yml`

```yaml
services:
  auth-proxy:
    image: nginx:1.27-alpine
    container_name: rackula-auth-proxy
    depends_on:
      rackula:
        condition: service_started
    ports:
      - "8080:8080"
    volumes:
      - ./nginx/nginx.conf:/etc/nginx/nginx.conf:ro
    secrets:
      - rackula_htpasswd
    restart: unless-stopped
    read_only: true
    security_opt:
      - no-new-privileges:true
    cap_drop:
      - ALL
    tmpfs:
      - /var/cache/nginx:size=10M
      - /var/run:size=1M
      - /tmp:size=5M
    networks:
      - rackula

  rackula:
    image: ghcr.io/rackulalives/rackula:persist
    container_name: rackula
    expose:
      - "8080"
    environment:
      - API_HOST=rackula-api
      - API_PORT=3001
      - RACKULA_LISTEN_PORT=8080
    depends_on:
      rackula-api:
        condition: service_healthy
    restart: unless-stopped
    read_only: true
    security_opt:
      - no-new-privileges:true
    cap_drop:
      - ALL
    tmpfs:
      - /var/cache/nginx:size=10M
      - /var/run:size=1M
      - /tmp:size=5M
      - /etc/nginx/conf.d:size=1M,uid=101,gid=101
    networks:
      - rackula

  rackula-api:
    image: ghcr.io/rackulalives/rackula-api:latest
    container_name: rackula-api
    expose:
      - "3001"
    volumes:
      - ./data:/data
    environment:
      - DATA_DIR=/data
      - RACKULA_API_PORT=3001
    restart: unless-stopped
    read_only: true
    security_opt:
      - no-new-privileges:true
    cap_drop:
      - ALL
    tmpfs:
      - /tmp:size=5M
    healthcheck:
      test: ["CMD-SHELL", "wget -qO- http://127.0.0.1:3001/health"]
      interval: 30s
      timeout: 10s
      start_period: 5s
      retries: 3
    networks:
      - rackula

secrets:
  rackula_htpasswd:
    file: ./secrets/rackula.htpasswd

networks:
  rackula: {}
```

#### 3) `nginx/nginx.conf`

```nginx
events {}

http {
    server_tokens off;
    access_log /dev/stdout;
    error_log /dev/stderr warn;

    upstream rackula_upstream {
        server rackula:8080;
        keepalive 16;
    }

    # Per-client API throttle; tune for your environment.
    limit_req_zone $binary_remote_addr zone=per_ip:10m rate=10r/s;

    server {
        listen 8080;
        server_name _;
        satisfy all; # Require all access controls to pass (no IP bypass).
        limit_req_status 429;
        client_max_body_size 5m; # Rackula's image limit. nginx defaults to 1m.

        # Unauthenticated endpoint for container liveness checks only.
        location = /healthz {
            access_log off;
            default_type text/plain;
            return 200 "OK\n";
        }

        # Frontend routes: protected.
        location / {
            auth_basic "Rackula Protected";
            auth_basic_user_file /run/secrets/rackula_htpasswd;
            limit_req zone=per_ip burst=20 nodelay;

            proxy_pass http://rackula_upstream;
            proxy_http_version 1.1;
            proxy_set_header Host $host;
            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
            proxy_connect_timeout 5s;
            proxy_send_timeout 30s;
            proxy_read_timeout 30s;
        }

        # Explicit API allowlist: health
        location = /api/health {
            auth_basic "Rackula Protected";
            auth_basic_user_file /run/secrets/rackula_htpasswd;

            limit_req zone=per_ip burst=20 nodelay;
            proxy_pass http://rackula_upstream;
            proxy_http_version 1.1;
            proxy_set_header Host $host;
            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
        }

        # Explicit API allowlist: layouts CRUD
        location ~ ^/api/layouts(/.*)?$ {
            auth_basic "Rackula Protected";
            auth_basic_user_file /run/secrets/rackula_htpasswd;

            limit_req zone=per_ip burst=20 nodelay;
            proxy_pass http://rackula_upstream;
            proxy_http_version 1.1;
            proxy_set_header Host $host;
            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
        }

        # Explicit API allowlist: asset CRUD
        location ~ ^/api/assets(/.*)?$ {
            auth_basic "Rackula Protected";
            auth_basic_user_file /run/secrets/rackula_htpasswd;

            limit_req zone=per_ip burst=20 nodelay;
            proxy_pass http://rackula_upstream;
            proxy_http_version 1.1;
            proxy_set_header Host $host;
            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
        }

        # Explicit API allowlist: auth contract endpoints
        location ~ ^/api/auth(/.*)?$ {
            auth_basic "Rackula Protected";
            auth_basic_user_file /run/secrets/rackula_htpasswd;

            limit_req zone=per_ip burst=20 nodelay;
            proxy_pass http://rackula_upstream;
            proxy_http_version 1.1;
            proxy_set_header Host $host;
            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
        }

        # Deny-by-default for unexpected API paths.
        location /api/ {
            return 403;
        }
    }
}
```

#### 4) Start

```bash
docker compose up -d
```

Open `http://localhost:8080`.

### Validation Checklist (Manual)

Use these checks before sharing the deployment:

1. Anonymous users cannot open the app UI:

```bash
curl -i http://localhost:8080/
```

Expected: `401 Unauthorized`.

2. Anonymous users cannot read layouts:

```bash
curl -i http://localhost:8080/api/layouts
```

Expected: `401 Unauthorized`.

3. Anonymous users cannot mutate layouts:

```bash
curl -i -X PUT \
  http://localhost:8080/api/layouts/11111111-1111-4111-8111-111111111111 \
  -H "Content-Type: text/yaml" \
  --data-binary "metadata: {}"
```

Expected: `401 Unauthorized`.

4. Anonymous users cannot hit unknown API paths:

```bash
curl -i http://localhost:8080/api/internal/debug
```

Expected: `403 Forbidden`.

5. Authenticated requests succeed:

```bash
curl -i -u rackula-admin:YOUR_PASSWORD http://localhost:8080/api/health
```

Expected: `200 OK`.

6. API is not directly exposed on host ports:

```bash
docker ps --format 'table {{.Names}}\t{{.Ports}}'
curl -i http://localhost:3001/health
```

Expected:

- `rackula-api` has no `0.0.0.0:3001->...` mapping.
- direct host call to `:3001` fails.

7. Rate limiting is active on API routes:

```bash
seq 1 120 | xargs -I{} -P20 sh -c '
  curl -s -o /dev/null -w "%{http_code}\n" \
    -u rackula-admin:YOUR_PASSWORD \
    http://localhost:8080/api/health
' | sort | uniq -c
```

Expected: mostly `200`, with some `429` under burst load.

### LAN-Only vs TLS-Enabled Internal Deployments

#### LAN-only (minimum stop-gap)

- Keep auth-proxy on `:8080`.
- Restrict network access to trusted subnets with host firewall rules.
- Do not expose this endpoint on the public internet.

#### TLS-enabled internal deployment (recommended)

For any environment beyond a fully trusted LAN segment, terminate TLS at the auth proxy.

Example adjustment:

```nginx
server {
    listen 80;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name rackula.internal.example;
    ssl_certificate /etc/nginx/certs/fullchain.pem;
    ssl_certificate_key /etc/nginx/certs/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers 'ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-CHACHA20-POLY1305:ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256';
    add_header Strict-Transport-Security "max-age=63072000; includeSubDomains" always;

    # Keep the same protected locations from the base config.
}
```

Also mount certificate files into `auth-proxy` read-only and publish `443`. Only enable HSTS after confirming all subdomains are HTTPS-only to avoid client lockout. For production-hardened TLS settings, generate a tuned config from Mozilla SSL Configuration Generator: <https://ssl-config.mozilla.org/>.

### Credential Rotation and Secret Handling

- Store credentials in a secret file, not environment variables.
- Keep `./secrets/rackula.htpasswd` out of git (`.gitignore`) and set mode `600`.
- Rotate credentials on a regular schedule and immediately after personnel/team changes.
- Remove old users explicitly:

```bash
htpasswd -D ./secrets/rackula.htpasswd OLD_USERNAME
docker compose up -d --force-recreate auth-proxy
```

### Operational Notes

#### Schools

- Use separate credentials per class/lab where possible.
- Rotate at term boundaries and when staff changes.

#### Enterprises

- Treat Basic auth as interim only.
- Plan migration to centralized identity (OIDC/SAML via gateway or native app auth when available).
- Log and monitor repeated 401/403 and high-rate API write attempts.

#### Homelab teams

- Prefer per-person credentials over one shared credential.
- If you must share one credential, rotate aggressively and document who has access.

### Troubleshooting

#### 401 Unauthorized for valid users

Check:

- Username/password typo.
- Secret file mounted and readable at `/run/secrets/rackula_htpasswd`.
- NGINX is using the expected config.

Helpful commands:

```bash
docker compose logs auth-proxy --tail=200
docker compose exec auth-proxy ls -l /run/secrets
```

#### 502 Bad Gateway

Usually means proxy cannot reach Rackula or Rackula cannot reach API.

```bash
docker compose ps
docker compose logs rackula --tail=200
docker compose logs rackula-api --tail=200
docker compose exec auth-proxy wget -qO- http://rackula:8080/health
docker compose exec rackula wget -qO- http://rackula-api:3001/health
```

#### Reverse-proxy route issues

- If `/` is protected but `/api/*` is not, anonymous mutation is still possible.
- If `rackula-api` is published with host ports, clients can bypass proxy auth.
- If `satisfy any` is combined with broad `allow` rules, password checks can be bypassed.
- Keep API internal-only and route all client traffic through `auth-proxy`.

### References

- RFC 7617 (HTTP Basic): <https://www.rfc-editor.org/rfc/rfc7617>
- OWASP Web Service Security Cheat Sheet: <https://cheatsheetseries.owasp.org/cheatsheets/Web_Service_Security_Cheat_Sheet.html>
- OWASP Top 10 2025 A01 Broken Access Control: <https://owasp.org/Top10/2025/A01_2025-Broken_Access_Control/>
- OWASP API4:2023 Unrestricted Resource Consumption: <https://owasp.org/API-Security/editions/2023/en/0xa4-unrestricted-resource-consumption/>
- NGINX auth_basic module: <https://nginx.org/en/docs/http/ngx_http_auth_basic_module.html>
- NGINX access module (`allow`/`deny` evaluation order): <https://nginx.org/en/docs/http/ngx_http_access_module.html>
- NGINX core module (`satisfy all` vs `satisfy any`): <https://nginx.org/r/satisfy>
- NGINX request rate limiting (`limit_req`): <https://nginx.org/en/docs/http/ngx_http_limit_req_module.html>
- Docker Compose secrets: <https://docs.docker.com/compose/how-tos/use-secrets/>

---

## Environment Variables

All variables have sensible defaults. Only configure if you need to change something.

### Runtime Variables

| Variable | Default | Description |
| --- | --- | --- |
| `RACKULA_PORT` | `8080` | Host port for the web UI |
| `RACKULA_LISTEN_PORT` | `8080` | Port nginx listens on inside the container |
| `RACKULA_API_PORT` | `3001` | Port the API listens on |
| `API_HOST` | `rackula-api` | Hostname of API container (for nginx proxy) |
| `API_PORT` | `3001` | Port of API container (for nginx proxy) |
| `RACKULA_STORAGE_MODE` | `browser` | Frontend storage mode: `browser` or `server` (`docker-compose.persist.yml` defaults it to `server`) |
| `CORS_ORIGIN` | `http://localhost:8080` | Allowed browser origin(s) for API access (production-safe default) |
| `RACKULA_API_WRITE_TOKEN` | _unset_ | Optional bearer token required for API `PUT`/`DELETE` |
| `ALLOW_INSECURE_CORS` | `false` | Explicitly allow wildcard CORS in production (not recommended) |
| `NGINX_RESOLVER` | `127.0.0.11` | DNS resolver for nginx upstream resolution (override for Kubernetes) |
| `DATA_DIR` | `/data` | Path to data directory inside API container |
| `RACKULA_AUTH_MODE` | `none` | Auth gate mode: `none`, `local`, or `oidc` |
| `RACKULA_AUTH_SESSION_SECRET` | _unset_ | Required when auth mode is enabled (min 32 chars, use `openssl rand -hex 32`) |
| `RACKULA_AUTH_SESSION_COOKIE_SECURE` | `true` | Set `false` for local HTTP testing only |
| `RACKULA_LOCAL_USERNAME` | _unset_ | Username for local auth mode (min 3 chars) |
| `RACKULA_LOCAL_PASSWORD` | _unset_ | Password for local auth mode (min 12 chars) |
| `RACKULA_OIDC_ISSUER` | _unset_ | OIDC issuer URL (required for `oidc` mode) |
| `RACKULA_OIDC_CLIENT_ID` | _unset_ | OIDC client ID (required for `oidc` mode) |
| `RACKULA_OIDC_CLIENT_SECRET` | _unset_ | OIDC client secret (required for `oidc` mode) |
| `RACKULA_TRUST_PROXY` | `0` | Set to `1` behind a TLS-terminating reverse proxy; enables HTTPS redirects via `X-Forwarded-Proto` |
| `RACKULA_BASE_URL` | `http://localhost:3000` | External URL for OIDC callback construction; set to your HTTPS URL behind a proxy |
| `RACKULA_OIDC_REDIRECT_URI` | _derived from BASE_URL_ | Explicit OIDC callback URL; must match the IdP's registered redirect URI exactly |
| `RACKULA_MAX_LAYOUTS` | `100` | Maximum number of stored layouts. Set to `0` for unlimited |
| `RACKULA_MAX_ASSETS_PER_LAYOUT` | `50` | Maximum number of assets per layout. Set to `0` for unlimited |
| `RACKULA_RATE_LIMIT_ENABLED` | `true` | Set to `false` to disable the in-app IP rate limiter |
| `RACKULA_RATE_LIMIT_WRITE_MAX` | `30` | Max write requests (PUT, DELETE) per IP per window |
| `RACKULA_RATE_LIMIT_WRITE_WINDOW_MS` | `60000` | Write rate-limit window in milliseconds |
| `RACKULA_RATE_LIMIT_READ_MAX` | `120` | Max read requests (GET, HEAD) per IP per window |
| `RACKULA_RATE_LIMIT_READ_WINDOW_MS` | `60000` | Read rate-limit window in milliseconds |
| `LOG_LEVEL` | `info` | API log verbosity: `trace`, `debug`, `info`, `warn`, `error`, `fatal`, or `silent` |

**Port mapping explained:**

By default, both `RACKULA_PORT` and `RACKULA_LISTEN_PORT` are `8080`, meaning:

- Host port 8080 → Container port 8080 → nginx listening on 8080

For most users, just set `RACKULA_PORT` to change the host port:

```bash
RACKULA_PORT=3000 docker compose up -d  # Access at localhost:3000
```

If you change the host/domain, set `CORS_ORIGIN` to the exact browser origin:

```bash
RACKULA_PORT=3000 CORS_ORIGIN=http://localhost:3000 docker compose up -d
```

If you need nginx to listen on a specific port inside the container (e.g., for rootless Podman or specific orchestration requirements), set both:

```bash
RACKULA_PORT=3000 RACKULA_LISTEN_PORT=3000 docker compose up -d
```

### Secure Production Example

For Internet-facing deployments, set explicit CORS and a write token:

```bash
CORS_ORIGIN=https://rack.example.com
RACKULA_API_WRITE_TOKEN=replace-with-long-random-secret
docker compose up -d
```

`RACKULA_API_WRITE_TOKEN` is injected by nginx to API requests and enforced on mutating API routes.

### Proxmox LXC Installer Variables

The Proxmox community-scripts installer generates the API config itself and takes no Rackula-specific variables. It writes `/opt/rackula/data/.env` with a random `RACKULA_API_WRITE_TOKEN`, `CORS_ORIGIN=http://localhost` and `ALLOW_INSECURE_CORS=false`, and installs the latest Bun to `/opt/bun`.

The frontend and API share an origin through nginx, so the default CORS setting works for direct access by IP or hostname. To change it, for example behind an HTTPS reverse proxy on another origin, edit `CORS_ORIGIN` in `/opt/rackula/data/.env` and run `systemctl restart rackula-api`. Updates keep `/opt/rackula/data`, including this file.

### Build-Time Variables

These require rebuilding the image - see [Building from Source](#building-from-source).

| Variable | Default | Description |
| --- | --- | --- |
| `APP_COMMIT` | `""` | Short commit hash reported in `version.json` (set by CI) |

Persistence is detected at runtime (the app probes the API on load), so there is no build-time persistence flag. The `:persist` tag signals the API-backed compose profile; the frontend image contents are the same.

---

## Troubleshooting

### "Persistence API unavailable"

The UI shows this when it can't reach the API.

**Check the API is running:**

```bash
docker ps | grep rackula-api
docker logs rackula-api
```

**Check containers can communicate:**

```bash
docker exec rackula wget -qO- http://rackula-api:3001/health
```

**Common causes:**

- API container not running
- Containers on different Docker networks
- Wrong `API_HOST` value

### Permission Denied Errors

The API runs as UID 1001 and needs write access to the data directory.

**Fix:**

```bash
sudo chown -R 1001:1001 ./data
```

### Container Keeps Restarting

**Check logs:**

```bash
docker logs rackula
docker logs rackula-api
```

**Common causes:**

- Port already in use: `RACKULA_PORT=8081 docker compose up -d`
- Data directory doesn't exist: `mkdir -p data`

### Layout Not Saving

1. Open browser DevTools (F12) → Network tab
2. Create or modify a layout
3. Look for `PUT /api/layouts/*` requests
4. If no API calls appear, you're using the wrong setup - use Option 1 (persistence compose file) not Option 2 (simple docker run)

### Checking the Version

Both the web UI and the API report their version over HTTP:

```bash
# Frontend (served by nginx) - works for both the default and :persist images
curl -fsS http://localhost:8080/version.json

# API backend
curl -fsS http://localhost:8080/api/version
```

Each returns `{ "version": "...", "commit": "...", "buildTime": "..." }`.

**Version alignment:** every image published for a given release - the default frontend, the `:persist` frontend, and `rackula-api` - reports the **same** version. If `/version.json` and `/api/version` disagree, your containers are from different releases. Pull the matching tags and recreate:

```bash
docker compose pull
docker compose up -d
```

Official images released together are guaranteed to match: a release-time CI check runs every published image and fails the release if their versions diverge, so a mismatch locally means stale tags rather than a bad release.

> Using the stop-gap auth proxy above? `/version.json` sits behind Basic auth like the rest of `/`, and `/api/version` is not in the API allowlist - add it the same way as `/api/health` if you want to query it through the proxy.

---

## Advanced

### Building from Source

If you need build-time customizations:

```bash
git clone https://github.com/RackulaLives/Rackula.git
cd Rackula

docker build \
  -t rackula:custom \
  -f deploy/Dockerfile .
```

Persistence needs no build flag: the app detects the API at runtime.

Then update your docker-compose.yml to use `image: rackula:custom`.

### Backup and Restore

**Backup:**

```bash
tar czf rackula-backup.tar.gz -C ./data .
```

**Restore:**

```bash
tar xzf rackula-backup.tar.gz -C ./data
```

### Data Directory Structure

```text
./data/
├── my-homelab-11111111-1111-4111-8111-111111111111/
│   ├── my-homelab.rackula.yaml
│   └── assets/
│       └── 33333333-3333-4333-8333-333333333333/
│           ├── front.png
│           └── rear.png
└── production-rack-22222222-2222-4222-8222-222222222222/
    └── production-rack.rackula.yaml
```

Each layout lives in its own folder named `{layout-name}-{layout-UUID}`, holding one `*.rackula.yaml` file. Custom device images are stored on disk, not in the YAML. The `assets/` folder appears only when a layout has at least one custom image, and each placed device that has an image gets a folder named after that placement's device UUID, with one file per face: `assets/{deviceId}/{face}.{ext}`. An image attached to a custom device type gets a folder named after the device-type slug instead: `assets/{device_type-slug}/{face}.{ext}`. The face is `front` or `rear`; the extension is `png`, `jpg`, or `webp`, derived from the image's sniffed bytes (see [Custom device image storage](#custom-device-image-storage) below).

### Security Hardening

The provided docker-compose.persist.yml includes:

- `read_only: true` - Immutable container filesystem
- `no-new-privileges` - Prevent privilege escalation
- `cap_drop: ALL` - Drop all Linux capabilities
- tmpfs mounts for writable directories
- production-safe CORS defaults (`CORS_ORIGIN`, `ALLOW_INSECURE_CORS=false`)
- optional write-route bearer auth (`RACKULA_API_WRITE_TOKEN`)

The API ships a hardening baseline for self-hosted deployments built from three abuse-resistance controls: write-route rate limiting, a mutating-request origin policy, and storage quotas. Each has safe defaults and operator overrides, described below.

### Rate Limiting

The API applies an in-process, per-IP rate limit to absorb bursts and abuse, independent of any reverse-proxy limit. Write requests (PUT, DELETE) and read requests (GET, HEAD) have separate budgets. It is enabled by default.

| Setting | Default | Description |
| --- | --- | --- |
| `RACKULA_RATE_LIMIT_ENABLED` | `true` | Set to `false` to disable in-app rate limits |
| `RACKULA_RATE_LIMIT_WRITE_MAX` | `30` | Max write requests per IP per window |
| `RACKULA_RATE_LIMIT_WRITE_WINDOW_MS` | `60000` | Write window length in milliseconds |
| `RACKULA_RATE_LIMIT_READ_MAX` | `120` | Max read requests per IP per window |
| `RACKULA_RATE_LIMIT_READ_WINDOW_MS` | `60000` | Read window length in milliseconds |

When a limit is exceeded the API returns HTTP 429 with a `Retry-After` header and a JSON body `{ "error": "Too Many Requests" }`. Rate limiting is skipped when the client IP cannot be determined. This is separate from, and complementary to, any NGINX `limit_req` applied at the proxy.

### Mutating-Request Origin Policy

For state-changing requests (POST, PUT, PATCH, DELETE), the API requires a trusted `Origin` (or `Referer`) header. This closes the cross-origin write gap that bearer-token checks alone do not cover, for example a malicious page in a victim's browser issuing writes to a reachable API.

The origin policy is enforced automatically when authentication is enabled and CSRF protection is active. Both require an explicit `CORS_ORIGIN` (wildcard origins are rejected in this mode), and the trusted origins are taken from `CORS_ORIGIN`. There is no separate toggle.

When enforced:

- Requests from a trusted origin pass.
- A valid write bearer token (`RACKULA_API_WRITE_TOKEN`) bypasses the origin check, for non-browser clients that cannot send an `Origin`.
- Mutating requests with no `Origin` or `Referer` and no valid token are rejected with HTTP 403.
- When auth is disabled or `CORS_ORIGIN` is a wildcard, the policy is skipped, because write-token auth alone protects write routes.

### Storage Quotas

Rackula enforces storage quotas to prevent unauthenticated or misconfigured clients from filling the disk with unlimited layout creates or asset uploads.

**Default limits:**

| Quota                     | Default | Env Variable                    |
| ------------------------- | ------- | ------------------------------- |
| Maximum layouts           | 100     | `RACKULA_MAX_LAYOUTS`           |
| Maximum assets per layout | 50      | `RACKULA_MAX_ASSETS_PER_LAYOUT` |

Set either to `0` to disable the limit (unlimited).

When a quota is exceeded:

- Layout limit reached returns HTTP 429 with a message to delete existing layouts
- Asset limit reached returns HTTP 507 with a message to remove existing assets

Layout quota only applies to new layouts. Updating an existing layout always succeeds.

Two request-body size caps apply alongside these count quotas: each uploaded image is limited to 5MB (`MAX_ASSET_SIZE`, in bytes, can lower it but not raise it), and each layout YAML body is limited to 1MB. If you run your own reverse proxy in front of Rackula, allow request bodies of 5MB there too. Both return HTTP 413 when exceeded. These are distinct from the count quotas above; see [Custom device image storage](#custom-device-image-storage) for how the caps interact.

### Logging

The API logs through a single pino logger. Verbosity is controlled by the `LOG_LEVEL` environment variable (default `info`), so debug tracing is off by default in production.

| `LOG_LEVEL`        | Output                                              |
| ------------------ | --------------------------------------------------- |
| `debug` or `trace` | Verbose tracing plus all info, warnings, and errors |
| `info` (default)   | Startup and operational info, warnings, and errors  |
| `warn`             | Warnings and errors only                            |
| `error` or `fatal` | Errors only                                         |
| `silent`           | No output                                           |

In production (`NODE_ENV=production`) logs are emitted as structured JSON, one object per line, suitable for log shippers. In non-production interactive terminals (TTY) logs are pretty-printed for readability; non-interactive runs (CI, systemd, Docker) still emit structured JSON.

### Single-User Design

Rackula is designed for personal use:

- **No user accounts** - All layouts are shared
- **No locking** - Concurrent edits use last-write-wins
- **No audit trail** - Changes overwrite immediately

For multi-user scenarios, deploy separate instances per user.
