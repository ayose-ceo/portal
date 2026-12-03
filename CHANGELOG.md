# Registro de cambios

Cada cambio o instalación nueva en el portal se apunta aquí (fecha · qué · por qué).

## 2026-12-03
- Repositorio creado en GitHub; `.gitignore` para excluir secretos y archivos generados; `chat.env.example`.
- Docmost («Notion») añadido a `services.json` con icono `doc` en `web/app.js`.

## 2026-12-02
- Botón de reiniciar/apagar con PIN (`energia/`, servicio `portal-energia`); límites en `nginx.conf`.
- Red Docker fija `172.19.0.0/16` en `docker-compose.yml`.

## 2026-12-01
- Portal inicial: nginx en Docker (puerto 8080), `collector/collect.py` por cron, `services.json`.
- Mascota animada y chat con Claude (`chat/`, `poner-token.sh`).
