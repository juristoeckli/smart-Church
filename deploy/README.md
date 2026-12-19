# Install and operate Smart-Church

## One-command installation

The supported self-hosted path is Docker Engine with the Docker Compose plugin on a Linux server. For a public certificate, point a public DNS name at the server and allow inbound TCP ports 80 and 443. If you do not have a public domain, leave that installer prompt blank and provide a hostname or IPv4 address that client devices can reach; the installer will use Caddy's self-signed HTTPS mode. Then run:

```sh
curl -fsSL https://github.com/juristoeckli/smart-Church/releases/latest/download/install.sh | sudo bash
```

The interactive terminal manager can also start the installation:

```sh
curl -fsSL https://github.com/juristoeckli/smart-Church/releases/latest/download/manage.sh | sudo bash
```

The installer downloads the latest deployment package, asks for the domain, church location name, connection mode, and release version, generates database and sync secrets, creates a protected `.env`, pulls the published release images and starts the stack. HTTPS mode serves TLS through Caddy on port 443. Caddy serves the app without redirects over HTTP on port 80, and the Smart-Church API service is also exposed directly on port 81. Port 81 bypasses Caddy; both HTTP paths are unencrypted and should be used only temporarily or on a trusted network. Leave the public domain blank to use Caddy HTTPS with its self-signed local certificate authority; the installer then asks for a client-reachable hostname or IPv4 address. Install Caddy's exported public root certificate as trusted on each client device to remove browser warnings. With a public domain, choose `https` to use Caddy with either `public` (automatically renewed Let's Encrypt certificate) or `self-signed`. Choose `direct-http` to run only the direct service on port 81, without Caddy or another proxy. The installer prints the HTTPS URL, both HTTP URLs, and one-time setup code; open either URL and use the code to create the first Server Administrator.

The bundled proxy uses a fixed private-network IP. Docker assigns other containers addresses from a separate IP range so they cannot take the proxy address.

To completely remove an installation, including its database, uploaded files, HTTPS certificates, backups, secrets, and configuration, run:

```sh
curl -fsSL https://github.com/juristoeckli/smart-Church/releases/latest/download/uninstall.sh | sudo bash
```

The uninstaller asks you to type `DELETE /opt/smart-church` before it removes anything. It removes all containers belonging to that Smart-Church Compose project; other containers on the server and Docker images stay untouched. To uninstall from a custom directory, pass `SMART_CHURCH_INSTALL_DIR` through `sudo`, for example: `curl -fsSL https://github.com/juristoeckli/smart-Church/releases/latest/download/uninstall.sh | sudo env SMART_CHURCH_INSTALL_DIR=/srv/smart-church bash`.

After installation, open a graphical terminal manager with `sudo ./deploy/manage.sh`. It uses `whiptail` or `dialog` when installed and otherwise provides a numbered terminal menu. The main screen shows database, API, and web health and refreshes every five seconds. Use it to check health, configure listening ports and host interface, select `main`, `beta`, or `dev`, and update to that branch's latest commit. The manager resolves the full commit SHA, checks that both images are published, and backs up before updating to that exact SHA. The selected branch is saved so **Force update** can pull its newest commit later, without publishing a release. If the branch build is still running, retry after it finishes. Branch builds may contain unfinished changes. The separate release update option continues to accept a release version such as `1.2.3` or `latest`. The manager also starts and stops services, follows logs, creates or restores backups, and uninstalls Smart-Church.
The bundled proxy uses a fixed private-network IP. Docker assigns other containers addresses from a separate IP range so they cannot take the proxy address.

To completely remove an installation, including its database, uploaded files, HTTPS certificates, backups, secrets, and configuration, run:

```sh
curl -fsSL https://github.com/juristoeckli/smart-Church/releases/latest/download/uninstall.sh | sudo bash
```

The uninstaller asks you to type `DELETE /opt/smart-church` before it removes anything. It removes all containers belonging to that Smart-Church Compose project; other containers on the server and Docker images stay untouched. To uninstall from a custom directory, pass `SMART_CHURCH_INSTALL_DIR` through `sudo`, for example: `curl -fsSL https://github.com/juristoeckli/smart-Church/releases/latest/download/uninstall.sh | sudo env SMART_CHURCH_INSTALL_DIR=/srv/smart-church bash`.

Enter a version such as `1.2.3` when prompted to pin a particular release. Keep the generated `.env` private. The setup page pre-fills the location name entered by the installer. If the location name is exactly `Steffisburg`, the Steffisburg-specific Video module is enabled; other locations do not receive it.

Requirements: a supported Linux host with Docker Engine, the Docker Compose plugin, `curl`, `tar`, and `openssl`. The installer checks these prerequisites but does not install Docker for you. HTTPS needs ports 80 and 443 available. Public certificates also require DNS to point to the host; self-signed certificates need their local CA trusted on clients. The direct HTTP service uses inbound TCP port 81.

## Existing central reverse proxy

1. Create `.env` with unique database credentials, the public HTTPS origin, a location name and a random sync-encryption key. Set `SMART_CHURCH_TRUST_PROXY` to the source IP/CIDR that Smart-Church sees for the proxy.
2. Keep `SMART_CHURCH_API_BIND_ADDRESS` and `SMART_CHURCH_WEB_BIND_ADDRESS` on loopback when the proxy is on the same host. If it is on another host, bind these ports to a private interface and firewall access to the proxy only.
3. Pull the selected release and start the stack:

   ```sh
   docker compose pull
   docker compose up -d
   ```

4. Configure the proxy to terminate HTTPS and route `/api/` to port 3001 and other paths to port 8080. Forward the original host, client address and HTTPS scheme, and allow WebSocket upgrades on `/api/`. See the [central Nginx example](nginx-central-example.conf).
5. Read the setup code with `docker compose logs api` and complete first-run setup at the public HTTPS address.

Do not expose the API or web upstream ports to the public internet. Production startup requires the browser Origin to match `SMART_CHURCH_WEB_ORIGIN` and the API to trust the configured proxy.

## Custom website domains

A location's site administrator can configure one domain pair under Website Pages → Custom website domain. The administrator owns the domain and adds both TXT verification records shown in Smart-Church. The `www` hostname is the public canonical host; the bare hostname redirects there. The two hostnames are reserved together and cannot be claimed by another location. DNS verification establishes ownership, while the proxy and certificate provider determine HTTPS availability.

For the bundled public HTTPS proxy, set `SMART_CHURCH_CADDYFILE=./deploy/Caddyfile.website-domains` in the deployment `.env` and configure the optional `SMART_CHURCH_WEBSITE_DOMAIN_CNAME_TARGET` and `SMART_CHURCH_WEBSITE_DOMAIN_A_RECORDS` routing hints with the actual public ingress values. The latter accepts comma-separated public IPv4 and IPv6 addresses. Apply the proxy configuration using the existing deployment process. Both custom hostnames must resolve to the ingress and permit public ports 80 and 443. The opt-in proxy routes all custom-domain paths to the API, uses the API's verified-domain allowlist for Caddy on-demand TLS, and keeps the configured Smart-Church administration host on its existing routes. The standard and self-signed Caddy configurations remain available. The opt-in proxy reserves port 80 for the administrator hostname and recognized website-domain redirects; the existing port 81 direct access is independent.

For an external reverse proxy, configure both domain hosts with valid HTTPS certificates and route their entire path space to the API (port 3001), including clean website pages, native detail routes, public media and forms. Forward the original Host and the trusted HTTPS scheme, set `X-Smart-Church-Website-Domain: 1`, and disable WebSocket upgrades on these website-only virtual hosts. An example Nginx location within the specific HTTPS virtual host is:

```nginx
location / {
    proxy_pass http://smart_church_api;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Smart-Church-Website-Domain 1;
    proxy_set_header Upgrade "";
    proxy_set_header Connection "";
}
```

The configured administration origin continues to govern all signed-in browser requests. Custom website hosts accept only scoped public website operations. Test both the bare and canonical addresses after DNS propagates and certificates become available. The TLS allowlist endpoint is internal to the trusted proxy and performs an indexed verification lookup; public requests must not be routed to it. Explicit revocation or a failed re-verification removes the hostname from public routing. A previously issued certificate may remain in the proxy cache, but the API no longer serves the revoked website on that hostname.

## Optional modules

Use **Modules** in `./deploy/manage.sh` to install, enable, disable, and configure optional modules. AMX uses a separate `smart-church-web-amx` image for its browser bundle and `smart-church-module-amx` for API files only. Remote desktop uses its own API and browser bundle image. An installation downloads only the optional code it uses. To install either module, open **Modules → Install / enable module** in the manager. The manager downloads the required images for the currently selected Smart-Church version and enables the module installation-wide. Module settings and data remain location-scoped. AMX uses the NetLinx address under **Settings → Modules → AMX**. Remote desktop destinations are configured under **Settings → Modules → Remote desktop**. Disabling a module turns it off installation-wide but keeps its image and settings so it can be re-enabled without downloading again. See [optional module packaging](../docs/optional-module-packaging.md) for image contents, install/update behavior, and release workflow.

Modules developed outside this repository can be installed from **Modules → Install external package**. Provide a local `.tar.gz` path on the server or an HTTPS URL. The archive must have a root `manifest.json`, a module-local `workerEntry` JavaScript file, and `web/module.js`; `web/module.css` and `web/assets/` are optional. External packages cannot use in-process `serverEntry`; their API runs as a supervised child process. Installation keeps the package disabled until a Server Administrator enables it under **Settings → Modules**. To remove one, disable it first, then use **Modules → Uninstall external package** and enter the exact module ID. Uninstall removes package files but keeps the module's database data.

Steffisburg Video has a module-owned Compose overlay and site configuration included in the deployment package. The included `streaming.steffisburg.json` contains the Steffisburg and linked site network/device settings. Configure the UniFi API key and optional DS-700 overrides through the manager or using `apps/api/src/modules/video-steffisburg/.env.example`. The UniFi API key is kept in `.env`, not in the module JSON. For manual Compose startup, set `SMART_CHURCH_STREAMING_CONFIG_PATH` to that file and include both Compose files:

```sh
docker compose -f compose.yaml -f deploy/compose.direct.yaml -f apps/api/src/modules/video-steffisburg/compose.yaml --profile bundled-proxy up -d
```

For a direct HTTP installation, include the direct-access overlay and start the database and API services without the Caddy profile:

```sh
docker compose -f compose.yaml -f deploy/compose.direct.yaml -f apps/api/src/modules/video-steffisburg/compose.yaml up -d db api
```

Remote desktop and other hardware integrations have separate prerequisites; they are not required for a standard church installation. The Remote desktop installer pulls its API files into the shared module volume and starts Guacamole only while the module is enabled.

## Backups and restore

Create a consistent backup of PostgreSQL and the persistent application-data volume:

```sh
./deploy/backup.sh
```

Backups are written to `backups/` with restrictive permissions. They include the database and persistent application-data volume, along with the app commit used when the backup was created. The manager's restore menu lists available backups newest first and accepts a custom backup directory path. Restoring a backup with a recorded commit also pulls and runs the matching API and web images. The `.env` is stored beside the deployment and must be copied separately into protected, encrypted recovery storage. Encrypt backups before copying them off the server and store the decryption key separately. Restore replaces the live database and all persistent application files; the command requires typing `RESTORE`:

```sh
./deploy/restore.sh /absolute/path/to/backups/20261027T120000Z
```

Practice restore on a separate server before relying on a backup. Include a copy of `.env` in a separately protected recovery location; it contains secrets required to run the restored service.

## Updates

Update to the latest release:

```sh
./deploy/update.sh
```

Pin a specific release:

```sh
./deploy/update.sh 1.2.3
```

The updater enables the bundled proxy's maintenance marker as soon as it confirms an update is needed, before syncing deployment files. It then validates and reloads the updated Caddy configuration before creating the backup or pulling app images. On servers installing this marker-based behavior for the first time, the page appears as soon as that Caddy reload completes. Caddy stays up while application services update, and the page remains available through full browser reloads until the updated long-running services are healthy and Caddy has reloaded its normal configuration. The maintenance page follows the saved Smart-Church light/dark preference, or the browser setting when the preference is set to System. One-shot module installers are excluded from the health wait; the API's health check already verifies their successful completion. If an update fails before recovery, the maintenance page stays enabled until a later successful update. The updater waits up to ten minutes for running services to recover; only after recovery does Compose apply pending Caddy container changes. Installations using an external Nginx proxy can apply the upstream-error fallback from `deploy/nginx-central-example.conf`. The direct API port 81 bypasses Caddy, so it cannot show the proxy maintenance page while the API itself is stopped. Database migrations may make a release incompatible with older code; if an update fails, restore the full pre-update backup and return `.env` to the previous `SMART_CHURCH_VERSION`.

## Operations

- Check services: `docker compose ps`
- Read recent logs: `docker compose logs --tail=200 api web db`
- Stop without deleting data: `docker compose down`
- Never use `docker compose down -v` for routine maintenance; it deletes database, application files and Caddy certificates.

PostgreSQL is private to the Compose network. The deployment runs a single API instance because the worker supervisor, sync timer and login throttling assume one process. Confirm the host firewall, backup recovery, disk capacity and release procedure for each installation.

## Publishing a release

Push a version tag such as `v1.2.3`. The GitHub Actions release workflow builds and publishes the API and web images to GitHub Container Registry and attaches the installer plus deployment package to the GitHub release. After the first publish, make both GHCR container packages public in the repository owner's package settings so installations can pull them without authentication.
