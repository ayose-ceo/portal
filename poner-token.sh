#!/usr/bin/env bash
# Guarda el token de Claude (sk-ant-oat01-...) en chat.env y reinicia el chat.
# Uso:  ~/portal/poner-token.sh      (pega el token cuando lo pida; no se verá en pantalla)
set -euo pipefail
cd "$(dirname "$0")"

echo "Pega el token que empieza por sk-ant-oat01- y pulsa Enter (no se mostrará):"
IFS= read -rs TOKEN
# Si el token se copió partido en varias líneas, juntamos el resto de lo pegado
while IFS= read -rs -t 0.5 MAS; do TOKEN+="$MAS"; done
echo
TOKEN="$(printf '%s' "$TOKEN" | tr -d '[:space:]')"

if [[ "$TOKEN" == *"#"* ]]; then
  echo "✘ Eso es el CÓDIGO del navegador (lleva #). Ese va en la terminal del login, no aquí."; exit 1
fi
if [[ "$TOKEN" != sk-ant-oat01-* ]]; then
  echo "✘ No parece un token válido: debe empezar por sk-ant-oat01-"; exit 1
fi

umask 077
cat > chat.env <<EOF
# Credenciales del chat (archivo privado, permisos 600). NO compartir.
# Suscripción de Claude: token de «claude setup-token». Clave de API: opcional (si está, tiene prioridad).
CLAUDE_CODE_OAUTH_TOKEN=${TOKEN}
ANTHROPIC_API_KEY=
# Modelo y nivel de esfuerzo (low = rápido)
CHAT_MODEL=claude-opus-5-5
CHAT_EFFORT=low
EOF
chmod 600 chat.env

echo "✔ Token guardado. Reiniciando el chat..."
docker compose up -d chat
echo "✔ Listo. Abre la mascota del portal y escríbele."
