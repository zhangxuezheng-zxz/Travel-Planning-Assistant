#!/usr/bin/env bash
# 120.53.94.209 当前使用的发布流程（与 deploy/activate.sh 的 124 共享环境不同）。
# 用法：bash activate-120.sh <release-name>
# 发布包和校验文件需先上传到 /home/ubuntu/travel-planner/server-release.tar.gz 和 .sha256。
set -euo pipefail
release_name="${1:?Supply a release name}"
[[ "$release_name" =~ ^[A-Za-z0-9._-]+$ ]] || exit 1
export PATH=/opt/travel-planner-node/bin:/usr/local/bin:/usr/bin:/bin

BASE=/home/ubuntu/travel-planner
REL="$BASE/releases/$release_name"
ENVFILE="$BASE/shared/.env"
WEBROOT=/var/www/travel-planner
WEBRELEASE="$WEBROOT/releases/$release_name"
cd "$BASE"

sha256sum -c server-release.sha256
test -f "$ENVFILE"

OLD_API=$(readlink -f "$BASE/current")
OLD_WEB=$(readlink -f "$WEBROOT/current")
test -d "$OLD_API/node_modules"

# 发布前数据库备份（应用数据库为 Docker 中的 travel_planner_app）。
mkdir -p "$BASE/shared"
sudo -n docker exec tpa-b-db-postgres-1 pg_dump -U travel_planner_app -d travel_planner_app \
  | gzip -c > "$BASE/shared/backup-${release_name}-pre.sql.gz"
chmod 600 "$BASE/shared/backup-${release_name}-pre.sql.gz"

rm -rf "$REL"
mkdir -p "$REL"
tar -xzf server-release.tar.gz -C "$REL"
ln -sfn "$ENVFILE" "$REL/.env"
# 继承上一版生产依赖；如依赖有变化，请先在该目录执行 npm ci --omit=dev --ignore-scripts。
cp -a "$OLD_API/node_modules" "$REL/node_modules"

cd "$REL"
npm run db:migrate

ln -sfn "$REL" "$BASE/current"
sudo -n systemctl restart travel-planner-api
ready=0
for _ in $(seq 1 30); do
  if curl -fsS -m 3 http://127.0.0.1:3000/api/ready >/dev/null; then
    ready=1
    break
  fi
  sleep 1
done
if [ "$ready" != 1 ]; then
  echo "API failed; rolling back current to $(basename "$OLD_API")"
  ln -sfn "$OLD_API" "$BASE/current"
  sudo -n systemctl restart travel-planner-api
  sudo -n journalctl -u travel-planner-api -n 40 --no-pager
  exit 1
fi

sudo -n install -d -m 0755 "$WEBROOT/releases"
sudo -n rm -rf "$WEBRELEASE"
sudo -n cp -R "$REL/apps/web/dist" "$WEBRELEASE"
sudo -n chmod -R u=rwX,go=rX "$WEBRELEASE"
sudo -n ln -sfn "$WEBRELEASE" "$WEBROOT/current"

# Nginx 默认没有 .webmanifest 的 MIME 映射，首次发布时补上。
if ! sudo -n grep -q webmanifest /etc/nginx/mime.types; then
  sudo -n cp /etc/nginx/mime.types /etc/nginx/mime.types.bak-$(date +%Y%m%d)
  sudo -n python3 - <<'PY'
from pathlib import Path
path = Path('/etc/nginx/mime.types')
text = path.read_text()
needle = '    application/manifest+json webmanifest;\n'
if needle not in text:
    idx = text.rfind('}')
    path.write_text(text[:idx] + needle + text[idx:])
PY
fi

sudo -n nginx -t
sudo -n systemctl reload nginx

echo "Deployed API=$release_name WEB=$WEBRELEASE (previous API=$(basename "$OLD_API") WEB=$(basename "$OLD_WEB"))"
curl -fsS -m 5 http://127.0.0.1:3000/api/ready
echo
curl -sS -m 5 -o /dev/null -w "manifest %{http_code} %{content_type}\n" http://127.0.0.1/manifest.webmanifest
curl -sS -m 5 -o /dev/null -w "sw %{http_code} %{content_type}\n" http://127.0.0.1/sw.js
curl -sS -m 5 http://127.0.0.1/ | grep -o 'manifest.webmanifest'
