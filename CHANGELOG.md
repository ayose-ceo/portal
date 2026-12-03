# Registro de cambios

Cada cambio o instalación nueva en el portal se apunta aquí (fecha · qué · por qué).

## 2026-12-03
- **Plex** instalado en Docker (`~/plex`, puerto 32400). Biblioteca en `~/media` (`/data` dentro del contenedor). Tarjeta en el portal (icono `play`).
- Disco nuevo de 100 GB (`/dev/sdb`) conectado; pendiente de formatear y montar en `~/media`.
- **Nextcloud 34** instalado en Docker (`~/nextcloud`, puerto 8081): app + cron + Postgres 16 + Redis. Cron en segundo plano, región ES, ventana de mantenimiento 03:00, app «almacenamiento externo» activada.
- **Syncthing** instalado en Docker (`~/syncthing`, panel 8384, sincronización 22000, descubrimiento 21027/udp). Carpeta de datos `~/sync`. Panel protegido con usuario/contraseña (`~/syncthing/credenciales.txt`).
- Portal: tarjetas de Nextcloud y Syncthing en `services.json`; iconos `cloud` y `sync` en `web/app.js`.
- Nueva carpeta `servicios/` con copias de referencia de los compose (Nextcloud, Syncthing, Docmost) y `.env.example` sin secretos.
- LEEME y README actualizados.
- Syncthing: ruta por defecto de carpetas = `/var/syncthing/sync` (para que lo compartido quede en `~/sync`).
- Repositorio creado en GitHub; `.gitignore` para excluir secretos y archivos generados; `chat.env.example`.
- Docmost («Notion») añadido a `services.json` con icono `doc` en `web/app.js`.

## 2026-12-02
- Botón de reiniciar/apagar con PIN (`energia/`, servicio `portal-energia`); límites en `nginx.conf`.
- Red Docker fija `172.19.0.0/16` en `docker-compose.yml`.

## 2026-12-01
- Portal inicial: nginx en Docker (puerto 8080), `collector/collect.py` por cron, `services.json`.
- Mascota animada y chat con Claude (`chat/`, `poner-token.sh`).
