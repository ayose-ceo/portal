#!/usr/bin/env bash
# Instala (o actualiza) el servicio que permite reiniciar/apagar desde el portal, y fija el PIN.
# Uso:  sudo ~/portal/energia/instalar.sh      (vuelve a ejecutarlo para cambiar el PIN)
# Desinstalar: sudo systemctl disable --now portal-energia && sudo rm /etc/systemd/system/portal-energia.service /usr/local/sbin/portal-energia && sudo rm -r /etc/portal-energia && sudo ufw delete allow proto tcp from 172.19.0.0/16 to 172.19.0.1 port 8099
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo "Ejecútalo con sudo:  sudo $0"; exit 1; }
DIR="$(cd "$(dirname "$0")" && pwd)"

echo "== 1/3  Copiando el programa y el servicio"
install -o root -g root -m 755 "$DIR/portal-energia.py" /usr/local/sbin/portal-energia
install -o root -g root -m 644 "$DIR/portal-energia.service" /etc/systemd/system/portal-energia.service
install -d -o root -g root -m 700 /etc/portal-energia

echo "== 2/3  PIN para reiniciar/apagar (mínimo 4 caracteres; no se verá al escribir)"
while :; do
  IFS= read -rsp "   PIN: " PIN1; echo
  IFS= read -rsp "   Repite el PIN: " PIN2; echo
  if [[ "$PIN1" != "$PIN2" ]]; then echo "   ✘ No coinciden, otra vez."; continue; fi
  if (( ${#PIN1} < 4 || ${#PIN1} > 64 )); then echo "   ✘ Debe tener entre 4 y 64 caracteres."; continue; fi
  break
done
# El PIN va por la entrada estándar (no aparece en la lista de procesos). Se guarda solo su hash.
printf '%s' "$PIN1" | python3 -I -c '
import hashlib, os, sys
pin = sys.stdin.read(); salt = os.urandom(16); it = 300000
dk = hashlib.pbkdf2_hmac("sha256", pin.encode(), salt, it)
old = os.umask(0o077)
with open("/etc/portal-energia/pin", "w") as f: f.write(f"pbkdf2_sha256${it}${salt.hex()}${dk.hex()}\n")
os.umask(old)'
unset PIN1 PIN2
chmod 600 /etc/portal-energia/pin

echo "== 3/3  Activando el servicio"
# Cortafuegos: permitir SOLO a la red Docker del portal (nginx) hablar con el servicio. Desde la LAN sigue cerrado.
if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then
  ufw allow proto tcp from 172.19.0.0/16 to 172.19.0.1 port 8099 comment 'portal-energia (solo nginx del portal)' >/dev/null
  echo "   Regla de cortafuegos añadida (solo red Docker del portal → puerto 8099)"
fi
systemctl daemon-reload
systemctl enable portal-energia >/dev/null 2>&1
systemctl restart portal-energia
sleep 1
systemctl --no-pager --lines=2 status portal-energia | sed -n '1,3p;$p'
echo
echo "✔ Listo. En el portal: botón de encendido (arriba a la derecha) → Reiniciar / Apagar."
