#!/usr/bin/env bash
set -Eeuo pipefail

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"
[[ -f .env ]] || { echo "Missing .env; run deploy/install.sh first." >&2; exit 1; }
# This updater must run from older installations that do not have the shared
# migration helper yet, so keep this first migration self-contained.
migrate_remote_desktop_env() {
  local env_file="${1:-.env}" tmp
  [[ -f "$env_file" ]] || return 0
  tmp="$(mktemp "${env_file}.XXXXXX")"
  awk '
    BEGIN {
      count = split("SYSTEM_LAPTOP_JSON_SECRET_KEY REMOTE_DESKTOP_JSON_SECRET_KEY SYSTEM_LAPTOP_RDP_HOST REMOTE_DESKTOP_RDP_HOST SYSTEM_LAPTOP_RDP_PORT REMOTE_DESKTOP_RDP_PORT SYSTEM_LAPTOP_RDP_USERNAME REMOTE_DESKTOP_RDP_USERNAME SYSTEM_LAPTOP_RDP_PASSWORD REMOTE_DESKTOP_RDP_PASSWORD SYSTEM_LAPTOP_GUACAMOLE_API_URL REMOTE_DESKTOP_GUACAMOLE_API_URL SYSTEM_LAPTOP_GUACD_IMAGE REMOTE_DESKTOP_GUACD_IMAGE SYSTEM_LAPTOP_GUACD_LOG_LEVEL REMOTE_DESKTOP_GUACD_LOG_LEVEL SMART_CHURCH_USE_SYSTEM_LAPTOP SMART_CHURCH_USE_REMOTE_DESKTOP", pairs, " ")
      for (i = 1; i <= count; i += 2) { old = pairs[i]; new = pairs[i + 1]; old_to_new[old] = new; new_to_old[new] = old }
    }
    {
      separator = index($0, "=")
      key = separator ? substr($0, 1, separator - 1) : ""
      if (key in old_to_new) {
        if (!(old_to_new[key] in seen_new)) migrated[old_to_new[key]] = substr($0, separator + 1)
        next
      }
      if (key in new_to_old) seen_new[key] = 1
      lines[++line_count] = $0
    }
    END {
      for (i = 1; i <= line_count; i++) print lines[i]
      for (i = 1; i <= count; i += 2) { key = pairs[i + 1]; if (key in migrated && !(key in seen_new)) print key "=" migrated[key] }
    }
  ' "$env_file" > "$tmp"
  chmod 600 "$tmp"
  mv "$tmp" "$env_file"
}
migrate_remote_desktop_env .env
initialize_remote_desktop_module_installation() {
  local installed active tmp
  installed="$(sed -n 's/^SMART_CHURCH_REMOTE_DESKTOP_MODULE_INSTALLED=//p' .env | tail -n 1)"
  [[ -n "$installed" ]] && return 0
  active="$(sed -n 's/^SMART_CHURCH_USE_REMOTE_DESKTOP=//p' .env | tail -n 1)"
  [[ "$active" == 1 ]] && installed=1 || installed=0
  tmp="$(mktemp .env.XXXXXX)"
  cat .env > "$tmp"
  printf 'SMART_CHURCH_REMOTE_DESKTOP_MODULE_INSTALLED=%s\n' "$installed" >> "$tmp"
  chmod 600 "$tmp"
  mv "$tmp" .env
}
initialize_remote_desktop_module_installation
version="${1:-latest}"
[[ "$version" =~ ^[A-Za-z0-9._-]+$ ]] || { echo "Use a release version such as 1.2.3 or latest." >&2; exit 1; }
version="${version#v}"
current_version="$(sed -n 's/^SMART_CHURCH_VERSION=//p' .env | tail -n 1)"
update_branch="$(sed -n 's/^SMART_CHURCH_UPDATE_BRANCH=//p' .env | tail -n 1)"
[[ -n "$update_branch" ]] || update_branch=release

# Resolve "latest" so rerunning the manager after installing the latest release
# does not create a needless backup, pull, and restart.
if [[ "$version" == "latest" ]]; then
  latest_tag="$(curl -fsSL --retry 3 https://api.github.com/repos/juristoeckli/smart-Church/releases/latest \
    | sed -n 's/.*"tag_name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1)"
  [[ -n "$latest_tag" ]] || { echo "Could not resolve the latest Smart-Church release." >&2; exit 1; }
  target_version="${latest_tag#v}"
else
  target_version="$version"
fi

current_normalized="${current_version#v}"
if [[ "$target_version" == "$current_normalized" ]]; then
  echo "Smart-Church is already at version $target_version; nothing to update."
  exit 0
fi

display_version="$current_version"
if [[ "$display_version" =~ ^[0-9a-f]{40}$ ]]; then display_version="${display_version:0:7}"; fi
echo "Current version: ${display_version:-unknown} ($update_branch); target: $target_version"

set_bundled_proxy_maintenance() {
  local mode="$1" caddy_id
  [[ "$(sed -n 's/^SMART_CHURCH_USE_BUNDLED_PROXY=//p' .env | tail -n 1)" == 1 ]] || return 0
  local -a compose_args=(-f compose.yaml)
  [[ -f deploy/compose.direct.yaml ]] && compose_args+=(-f deploy/compose.direct.yaml)
  caddy_id="$(docker compose "${compose_args[@]}" --profile bundled-proxy ps --quiet caddy)"
  if [[ -z "$caddy_id" ]] || [[ "$(docker inspect --format '{{.State.Running}}' "$caddy_id" 2>/dev/null || true)" != true ]]; then
    echo "Bundled Caddy must be running to show the update maintenance page; leaving app services untouched." >&2
    return 1
  fi
  if [[ "$mode" == on ]]; then
    docker compose "${compose_args[@]}" --profile bundled-proxy exec -T caddy sh -c 'touch /data/smart-church-maintenance'
    echo "Maintenance page enabled through bundled Caddy."
    if ! docker compose "${compose_args[@]}" --profile bundled-proxy exec -T api node --input-type=module -e 'const response = await fetch("http://127.0.0.1:3001/api/internal/maintenance/starting", { method: "POST" }); if (!response.ok) { console.error("Maintenance signal returned HTTP " + response.status); process.exitCode = 1; }'; then
      echo "Could not notify connected sessions; the maintenance page will still be served on their next request." >&2
    fi
  else
    docker compose "${compose_args[@]}" --profile bundled-proxy exec -T caddy sh -c 'rm -f /data/smart-church-maintenance'
    echo "Maintenance page disabled; updated site is available."
  fi
}

sync_deployment_files() {
  local temp_dir source_url tag file mode local_path custom_proxy_status
  local custom_proxy_file=deploy/Caddyfile.website-domains
  local files=(
    compose.yaml
    .env.production.example
    deploy/compose.direct.yaml
    deploy/compose.amx.yaml
    deploy/compose.module-packages.yaml
    deploy/compose.remote-desktop.yaml
    deploy/README.md
    deploy/Caddyfile
    deploy/Caddyfile.self-signed
    deploy/install.sh
    deploy/uninstall.sh
    deploy/backup.sh
    deploy/restore.sh
    deploy/update.sh
    deploy/manage.sh
    deploy/remote-desktop-env.sh
    deploy/nginx-central-example.conf
    apps/api/src/modules/video-steffisburg/compose.yaml
    apps/api/src/modules/video-steffisburg/streaming.example.json
    apps/api/src/modules/video-steffisburg/.env.example
    apps/api/src/modules/video-steffisburg/README.md
    apps/api/src/modules/remote-desktop/compose.yaml
    apps/api/src/modules/remote-desktop/manager.sh
    apps/api/src/modules/remote-desktop/guacd-log-entrypoint.sh
    apps/api/src/modules/remote-desktop/guacd-wave2.patch
    apps/api/src/modules/remote-desktop/build-guacd.sh
  )
  temp_dir="$(mktemp -d)"
  trap 'rm -rf "$temp_dir"' RETURN

  if [[ "$version" =~ ^[0-9a-f]{40}$ ]]; then
    for file in "${files[@]}" apps/api/src/modules/video-steffisburg/streaming.steffisburg.json; do
      source_url="https://raw.githubusercontent.com/juristoeckli/smart-Church/$version/$file"
      curl -fsSL --retry 3 "$source_url" -o "$temp_dir/${file//\//_}" || {
        echo "Could not retrieve deployment file $file from commit $version." >&2
        return 1
      }
    done
    source_url="https://raw.githubusercontent.com/juristoeckli/smart-Church/$version/$custom_proxy_file"
    custom_proxy_status="$(curl -sSL --retry 3 -w '%{http_code}' "$source_url" -o "$temp_dir/${custom_proxy_file//\//_}")" || return 1
    if [[ "$custom_proxy_status" == 200 ]]; then
      files+=("$custom_proxy_file")
    elif [[ "$custom_proxy_status" != 404 ]]; then
      echo "Could not retrieve optional website-domain proxy configuration from commit $version (HTTP $custom_proxy_status)." >&2
      return 1
    fi
  else
    if [[ "$version" == "latest" ]]; then
      source_url="https://github.com/juristoeckli/smart-Church/releases/latest/download/smart-church-deploy.tar.gz"
    else
      tag="v$version"
      source_url="https://github.com/juristoeckli/smart-Church/releases/download/$tag/smart-church-deploy.tar.gz"
    fi
    curl -fsSL --retry 3 "$source_url" -o "$temp_dir/deploy.tar.gz" || {
      echo "Could not retrieve the deployment package for $version." >&2
      return 1
    }
    tar -xzf "$temp_dir/deploy.tar.gz" -C "$temp_dir"
    [[ ! -f "$temp_dir/$custom_proxy_file" ]] || files+=("$custom_proxy_file")
  fi

  if [[ "$(sed -n 's/^SMART_CHURCH_CADDYFILE=//p' .env | tail -n 1)" == *"$custom_proxy_file" && " ${files[*]} " != *" $custom_proxy_file "* ]]; then
    echo "The selected version predates custom website domain proxy support. Select the standard Caddyfile before downgrading." >&2
    return 1
  fi

  for file in "${files[@]}"; do
    local_path="$temp_dir/$file"
    if [[ "$version" =~ ^[0-9a-f]{40}$ ]]; then
      local_path="$temp_dir/${file//\//_}"
    fi
    [[ -f "$local_path" ]] || { echo "Deployment package is missing $file." >&2; return 1; }
    mode=644
    [[ "$file" == deploy/*.sh ]] && mode=755
    if [[ "$file" == deploy/Caddyfile || "$file" == deploy/Caddyfile.self-signed || "$file" == "$custom_proxy_file" ]] && [[ -f "$root/$file" ]]; then
      # These files are bind-mounted into Caddy. Write in place so its mount
      # keeps seeing the new content when the updater hot-reloads the config.
      cat "$local_path" > "$root/$file"
      chmod "$mode" "$root/$file"
    else
      install -D -m "$mode" "$local_path" "$root/$file"
    fi
  done

  local config_file="apps/api/src/modules/video-steffisburg/streaming.steffisburg.json"
  if [[ ! -e "$root/$config_file" ]]; then
    if [[ "$version" =~ ^[0-9a-f]{40}$ ]]; then
      local_path="$temp_dir/${config_file//\//_}"
    else
      local_path="$temp_dir/$config_file"
    fi
    if [[ -f "$local_path" ]]; then install -D -m 644 "$local_path" "$root/$config_file"; fi
  fi
  trap - RETURN
  rm -rf "$temp_dir"
}

set_bundled_proxy_maintenance on
sync_deployment_files || exit 1

reload_bundled_proxy() {
  [[ "$(sed -n 's/^SMART_CHURCH_USE_BUNDLED_PROXY=//p' .env | tail -n 1)" == 1 ]] || return 0
  local compose_args=(-f compose.yaml)
  [[ -f deploy/compose.direct.yaml ]] && compose_args+=(-f deploy/compose.direct.yaml)
  local caddy_id
  caddy_id="$(docker compose "${compose_args[@]}" --profile bundled-proxy ps --quiet caddy)"
  if [[ -z "$caddy_id" ]] || [[ "$(docker inspect --format '{{.State.Running}}' "$caddy_id" 2>/dev/null || true)" != true ]]; then
    echo "Bundled Caddy is not running; its startup is deferred until app services are healthy."
    return 0
  fi
  docker compose "${compose_args[@]}" --profile bundled-proxy exec -T caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
  docker compose "${compose_args[@]}" --profile bundled-proxy exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
}

reload_bundled_proxy
if ! bash ./deploy/backup.sh; then
  set_bundled_proxy_maintenance off || true
  exit 1
fi

sync_video_module() {
  local module_dir="apps/api/src/modules/video-steffisburg"
  local temp_dir archive tag source_url
  [[ -d "$module_dir" ]] || mkdir -p "$module_dir"
  temp_dir="$(mktemp -d)"
  trap 'rm -rf "$temp_dir"' RETURN

  if [[ "$version" =~ ^[0-9a-f]{40}$ ]]; then
    for file in compose.yaml streaming.steffisburg.json; do
      source_url="https://raw.githubusercontent.com/juristoeckli/smart-Church/$version/apps/api/src/modules/video-steffisburg/$file"
      curl -fsSL --retry 3 "$source_url" -o "$temp_dir/$file" || {
        echo "Could not retrieve the Video & streaming module files for commit $version." >&2
        return 1
      }
    done
  else
    if [[ "$version" == "latest" ]]; then
      source_url="https://github.com/juristoeckli/smart-Church/releases/latest/download/smart-church-deploy.tar.gz"
    else
      tag="v$version"
      source_url="https://github.com/juristoeckli/smart-Church/releases/download/$tag/smart-church-deploy.tar.gz"
    fi
    if curl -fsSL --retry 3 "$source_url" -o "$temp_dir/deploy.tar.gz"; then
      for file in compose.yaml streaming.steffisburg.json; do
        tar -xOzf "$temp_dir/deploy.tar.gz" "apps/api/src/modules/video-steffisburg/$file" > "$temp_dir/$file" || {
          echo "The deployment package does not include the Video & streaming module's $file." >&2
          return 1
        }
      done
    else
      echo "The selected release has no downloadable deployment package; leaving module files unchanged."
      return 0
    fi
  fi

  install -m 644 "$temp_dir/compose.yaml" "$module_dir/compose.yaml"
  if [[ ! -e "$module_dir/streaming.steffisburg.json" ]]; then
    install -m 644 "$temp_dir/streaming.steffisburg.json" "$module_dir/streaming.steffisburg.json"
    echo "Installed the bundled Steffisburg Video configuration."
  else
    echo "Kept the existing Steffisburg Video configuration."
  fi
  trap - RETURN
  rm -rf "$temp_dir"
}

department_name="$(sed -n 's/^SMART_CHURCH_DEPARTMENT_NAME=//p' .env | tail -n 1)"
streaming_config="$(sed -n 's/^SMART_CHURCH_STREAMING_CONFIG_PATH=//p' .env | tail -n 1)"
if [[ "$department_name" == "Steffisburg" || -n "$streaming_config" ]]; then
  command -v curl >/dev/null || { echo "curl is required to update the Video & streaming module files." >&2; exit 1; }
  sync_video_module || exit 1
  if [[ "$department_name" == "Steffisburg" && -z "$streaming_config" && -f apps/api/src/modules/video-steffisburg/streaming.steffisburg.json ]]; then
    printf '%s\n' 'SMART_CHURCH_STREAMING_CONFIG_PATH=./apps/api/src/modules/video-steffisburg/streaming.steffisburg.json' >> .env
    streaming_config="./apps/api/src/modules/video-steffisburg/streaming.steffisburg.json"
  fi
fi

tmp="$(mktemp .env.XXXXXX)"
trap 'rm -f "$tmp"' EXIT
awk -v version="$target_version" '
  BEGIN { found = 0 }
  /^SMART_CHURCH_VERSION=/ { print "SMART_CHURCH_VERSION=" version; found = 1; next }
  { print }
  END { if (!found) print "SMART_CHURCH_VERSION=" version }
' .env > "$tmp"
chmod 600 "$tmp"
mv "$tmp" .env
trap - EXIT

compose_files=(-f compose.yaml)
if [[ -f deploy/compose.amx.yaml ]] && grep -q '^SMART_CHURCH_USE_AMX_MODULE=1' .env; then
  compose_files+=(-f deploy/compose.amx.yaml)
fi
if [[ -f deploy/compose.remote-desktop.yaml ]] && grep -q '^SMART_CHURCH_REMOTE_DESKTOP_MODULE_INSTALLED=1' .env; then
  compose_files+=(-f deploy/compose.remote-desktop.yaml)
fi
if [[ -f deploy/compose.direct.yaml ]]; then
  compose_files+=(-f deploy/compose.direct.yaml)
fi
if [[ -f apps/api/src/modules/video-steffisburg/compose.yaml ]] && grep -q '^SMART_CHURCH_STREAMING_CONFIG_PATH=' .env; then
  compose_files+=(-f apps/api/src/modules/video-steffisburg/compose.yaml)
fi
if [[ -f apps/api/src/modules/remote-desktop/compose.yaml ]] && grep -q '^SMART_CHURCH_USE_REMOTE_DESKTOP=1' .env; then
  compose_files+=(-f apps/api/src/modules/remote-desktop/compose.yaml)
fi
profile_args=()
if grep -q '^SMART_CHURCH_USE_BUNDLED_PROXY=1' .env; then profile_args+=(--profile bundled-proxy); fi
if grep -q '^SMART_CHURCH_USE_REMOTE_DESKTOP=1' .env; then profile_args+=(--profile remote-desktop); fi
pull_services=(db api web)
health_services=(db api web)
if grep -q '^SMART_CHURCH_USE_AMX_MODULE=1' .env; then pull_services+=(amx-module); fi
if grep -q '^SMART_CHURCH_REMOTE_DESKTOP_MODULE_INSTALLED=1' .env; then pull_services+=(remote-desktop-module); fi
# Keep the always-on front proxy on its existing image during app updates.
if grep -q '^SMART_CHURCH_USE_REMOTE_DESKTOP=1' .env; then
  pull_services+=(remote-desktop-guacamole)
  health_services+=(remote-desktop-guacamole remote-desktop-guacd)
  guacd_image="$(sed -n 's/^REMOTE_DESKTOP_GUACD_IMAGE=//p' .env | tail -n 1)"
  if [[ "$guacd_image" == "smart-church/guacd:1.6.0-wave2" ]]; then
    docker image inspect "$guacd_image" >/dev/null 2>&1 || {
      echo "The locally built Wave2 guacd image is missing. Rebuild it with: bash ./apps/api/src/modules/remote-desktop/build-guacd.sh" >&2
      exit 1
    }
  else
    pull_services+=(remote-desktop-guacd)
  fi
fi

docker compose "${compose_files[@]}" "${profile_args[@]}" pull "${pull_services[@]}"
docker compose "${compose_files[@]}" "${profile_args[@]}" up -d "${pull_services[@]}"

wait_for_services_healthy() {
  local timeout_seconds=600 interval_seconds=5 elapsed=0 service container_id state health
  local -a containers=()
  while (( elapsed < timeout_seconds )); do
    local all_healthy=true
    for service in "${health_services[@]}"; do
      mapfile -t containers < <(docker compose "${compose_files[@]}" "${profile_args[@]}" ps --all --quiet "$service")
      if ((${#containers[@]} == 0)); then
        echo "Waiting for $service container to be created..."
        all_healthy=false
        continue
      fi
      for container_id in "${containers[@]}"; do
        read -r state health < <(docker inspect --format '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}no-healthcheck{{end}}' "$container_id")
        if [[ "$state" != running ]] || [[ "$health" != healthy && "$health" != no-healthcheck ]]; then
          echo "Waiting for $service ($container_id): state=$state health=$health"
          all_healthy=false
        fi
      done
    done
    if [[ "$all_healthy" == true ]]; then
      echo "All updated services are running and healthy where health checks are configured."
      return 0
    fi
    sleep "$interval_seconds"
    elapsed=$((elapsed + interval_seconds))
  done
  echo "Updated services did not become healthy within ${timeout_seconds}s; leaving the existing proxy untouched." >&2
  return 1
}

wait_for_services_healthy || exit 1

# Keep the existing proxy container out of the app restart. If Compose needs to
# create or recreate it for the new deployment config, do that only after the
# updated app services have recovered.
if grep -q '^SMART_CHURCH_USE_BUNDLED_PROXY=1' .env; then
  docker compose "${compose_files[@]}" "${profile_args[@]}" up -d caddy
  docker compose "${compose_files[@]}" "${profile_args[@]}" exec -T caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
  docker compose "${compose_files[@]}" "${profile_args[@]}" exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
fi
set_bundled_proxy_maintenance off
# Remove containers left behind by the pre-Remote-desktop Compose service names.
project_name="${COMPOSE_PROJECT_NAME:-$(sed -n 's/^COMPOSE_PROJECT_NAME=//p' .env | tail -n 1)}"
project_name="${project_name:-$(basename -- "$root")}"
for old_service in system-laptop-guacamole system-laptop-guacd; do
  old_containers="$(docker ps --all --quiet --filter "label=com.docker.compose.project=$project_name" --filter "label=com.docker.compose.service=$old_service")"
  if [[ -n "$old_containers" ]]; then docker rm --force $old_containers >/dev/null; fi
done
echo "Updated to $target_version. Verify with: docker compose ps"
echo "If migration or startup fails, restore the backup created immediately before this update."
