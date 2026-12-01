#!/bin/sh
# Установка журнала действий и записи сессий для ems.ataenergo.kg (запускать на сервере от root).
# Идемпотентно: секрет и логин поставщика создаются один раз.
set -eu
SRC=$(cd "$(dirname "$0")" && pwd)
APP=/root/projects/ata-energo
STAMP=$(date +%Y%m%d-%H%M%S)

cp -p /etc/nginx/sites-available/ems "/etc/nginx/sites-available/ems.bak-$STAMP" 2>/dev/null || true
cp -p /etc/nginx/ems.htpasswd "/root/ems.htpasswd.bak-$STAMP"
mkdir -p /var/log/nginx/ems /var/www/ems-audit

# Общий секрет nginx ↔ API
[ -s /root/ems-audit-key.txt ] || (umask 077; openssl rand -hex 32 > /root/ems-audit-key.txt)
KEY=$(cat /root/ems-audit-key.txt)
umask 027
cat > /etc/nginx/snippets/ems-audit-headers.conf <<EOF
proxy_set_header X-Audit-Key $KEY;
proxy_set_header X-Audit-User \$remote_user;
proxy_set_header X-Audit-IP \$remote_addr;
proxy_set_header X-Audit-UA \$http_user_agent;
proxy_set_header X-Audit-Gateway "http://172.17.0.1:20001";
proxy_set_header Authorization "";
proxy_set_header Cookie "";
proxy_http_version 1.1;
EOF
umask 022
grep -q '^EMS_AUDIT_KEY=' "$APP/.env" || echo "EMS_AUDIT_KEY=$KEY" >> "$APP/.env"

# Логин поставщика (записывается и журналируется)
if ! grep -q '^vendor:' /etc/nginx/ems.htpasswd; then
  (umask 077; openssl rand -base64 18 | tr -d '/+=' | cut -c1-16 > /root/ems-vendor-password.txt)
  printf 'vendor:%s\n' "$(openssl passwd -apr1 "$(cat /root/ems-vendor-password.txt)")" >> /etc/nginx/ems.htpasswd
fi

cp "$SRC/rec.js" /var/www/ems-audit/rec.js
cp "$SRC/snippets/ems-proxy.conf" /etc/nginx/snippets/ems-proxy.conf
cp "$SRC/ems.conf" /etc/nginx/sites-available/ems

cat > /etc/logrotate.d/ems-audit <<'EOF'
/var/log/nginx/ems/*.log {
    weekly
    rotate 104
    compress
    delaycompress
    missingok
    notifempty
    create 0640 www-data adm
    sharedscripts
    postrotate
        [ -s /run/nginx.pid ] && kill -USR1 "$(cat /run/nginx.pid)"
    endscript
}
EOF

nginx -t
systemctl reload nginx
echo "nginx: ok"
