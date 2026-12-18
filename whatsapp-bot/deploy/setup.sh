#!/usr/bin/env bash
# Sets up (or updates) the «الملعب» WhatsApp bot on a fresh Ubuntu server:
# Docker, a little swap, the firewall for HTTPS, the settings, then the bot
# behind Caddy. Run it again at any time to update: it keeps the settings
# and the link to the number.
#
#   sudo bash whatsapp-bot/deploy/setup.sh
#
# It asks for the bot's secret (the same WHATSAPP_BOT_SECRET as in Vercel)
# without showing it, and keeps it only in deploy/.env (readable by root only).
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$here"

if [[ $EUID -ne 0 ]]; then
  echo "شغّله بـ sudo: sudo bash $0" >&2
  exit 1
fi

say() { printf '\n== %s\n' "$*"; }

say "Docker"
if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; then
  apt-get update -y
  apt-get install -y ca-certificates curl
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  # shellcheck source=/dev/null
  . /etc/os-release
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -y
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
systemctl enable --now docker

say "Swap (the smallest free servers have 1 GB of memory)"
if ! grep -q /swapfile <<<"$(swapon --show)"; then
  if [[ ! -f /swapfile ]]; then
    fallocate -l 2G /swapfile
    chmod 600 /swapfile
    mkswap /swapfile
  fi
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

say "Firewall: ports 80 and 443"
# Oracle's Ubuntu images refuse every incoming port but SSH in the server's
# own firewall (on top of the cloud's Security List): open the two HTTPS needs.
if command -v iptables >/dev/null; then
  for port in 80 443; do
    iptables -C INPUT -p tcp --dport "$port" -m state --state NEW -j ACCEPT 2>/dev/null && continue
    # Just before the rule that refuses everything else (or at the end when there is none).
    reject_at="$(iptables -L INPUT --line-numbers -n | awk '$2 == "REJECT" { print $1; exit }')"
    if [[ -n "$reject_at" ]]; then
      iptables -I INPUT "$reject_at" -p tcp --dport "$port" -m state --state NEW -j ACCEPT
    else
      iptables -A INPUT -p tcp --dport "$port" -m state --state NEW -j ACCEPT
    fi
  done
  if command -v netfilter-persistent >/dev/null; then
    netfilter-persistent save >/dev/null
  else
    DEBIAN_FRONTEND=noninteractive apt-get install -y iptables-persistent >/dev/null
    netfilter-persistent save >/dev/null
  fi
fi
if command -v ufw >/dev/null && grep -q "Status: active" <<<"$(ufw status)"; then
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
fi

say "Settings"
touch .env
chmod 600 .env
get() { grep -E "^$1=" .env | tail -1 | cut -d= -f2- || true; }
put() {
  local name="$1" value="$2"
  grep -vE "^${name}=" .env > .env.new || true
  printf '%s=%s\n' "$name" "$value" >> .env.new
  mv .env.new .env
  chmod 600 .env
}

ip="$(curl -fsS4 --max-time 10 https://api.ipify.org || true)"
if [[ ! "$ip" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "لم أعرف عنوان الخادم العام (IPv4). هل للخادم عنوان عام؟" >&2
  exit 1
fi
# A name for the address that HTTPS certificates can be issued for, with no
# domain to buy: sslip.io answers 203-0-113-7.sslip.io with 203.0.113.7.
put BOT_HOST "${ip//./-}.sslip.io"

site="$(get SITE_URL)"
put SITE_URL "${site:-https://al-malab.vercel.app}"

if [[ -z "$(get WHATSAPP_BOT_SECRET)" ]]; then
  echo "الصق قيمة WHATSAPP_BOT_SECRET من Vercel (لن تظهر أثناء اللصق)، ثم Enter:"
  read -rs secret
  echo
  secret="$(printf '%s' "$secret" | tr -d '[:space:]')"
  if [[ ${#secret} -lt 32 ]]; then
    echo "السر أقصر من 32 حرفاً: انسخه كاملاً من Vercel ← Settings ← Environment Variables." >&2
    exit 1
  fi
  put WHATSAPP_BOT_SECRET "$secret"
  unset secret
fi

say "The bot"
docker compose up -d --build --remove-orphans
docker image prune -f >/dev/null

host="$(get BOT_HOST)"
say "Waiting for https://${host}"
for _ in $(seq 1 40); do
  if curl -fsS --max-time 5 "https://${host}/healthz" >/dev/null 2>&1; then
    cat <<DONE

تم. البوت يعمل على:

    https://${host}

1) في Vercel ← المشروع ← Settings ← Environment Variables:
   اجعل WHATSAPP_BOT_URL = https://${host}
   ثم Deployments ← آخر نشر ← Redeploy.
2) في الموقع: الإدارة ← الإعدادات ← بوت واتساب، وامسح رمز QR من هاتف رقم «الملعب»
   (واتساب ← الأجهزة المرتبطة ← ربط جهاز).

DONE
    exit 0
  fi
  sleep 3
done
echo "لم يرد البوت عبر HTTPS بعد. تحقق أن المنفذين 80 و443 مفتوحان في Security List في Oracle، ثم شغّل السكربت مرة أخرى." >&2
echo "السجلات: sudo docker compose -f $here/compose.yaml logs --tail 50" >&2
exit 1
