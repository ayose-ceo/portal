# Portal de inicio del servidor

Abrir: **http://192.168.1.172:8080**

| Archivo | Qué es |
|---|---|
| `web/index.html`, `web/styles.css`, `web/app.js` | La página (diseño y lógica) |
| `services.json` | **Lista de apps y servicios que se muestran — edítala para añadir más** |
| `collector/collect.py` | Recoge el estado del servidor y escribe `web/status.json` |
| `docker-compose.yml`, `nginx.conf` | Servidor web (nginx en Docker, puerto 8080) |

## Añadir una app nueva
Edita `services.json` → sección `apps`:
```json
{ "id": "grafana", "name": "Grafana", "description": "Gráficas",
  "url": "http://{host}:3000", "check": "http://127.0.0.1:3000/",
  "icon": "globe", "accent": "#f2a33a" }
```
Iconos: `workflow`, `shop`, `home`, `globe`, `doc`, `cloud`, `sync`. Aparece sola en ≤15 s.
Los contenedores Docker se detectan automáticamente.

## Comandos (desde ~/portal)
- Reiniciar web: `docker compose restart`
- Forzar recolección: `python3 collector/collect.py`
- Parar portal: `docker compose down`

## Actualización automática (cron)
```
* * * * * /usr/bin/python3 -I /home/evo7/portal/collector/collect.py --loop 4 --interval 15 >/dev/null 2>>/home/evo7/portal/collector/error.log
```

## Mascota + chat con Claude
- Imágenes: `web/img/mascota.png` y `web/img/mascota-parpadeo.png` (PNG transparente). Se regeneran con `mascota/tools/process.py`.
- Backend: `chat/server.py` (contenedor `portal-chat`). Usa **tu suscripción de Claude** a través de Claude Code. Sin herramientas: solo conversa.
- **Activar o renovar el token** (dura 1 año):
  1. `cd ~/portal && docker compose run --rm chat claude setup-token` → abre el enlace (tecla `c` para copiarlo), autoriza y pega el código (el que lleva `#`) **en esa terminal**.
  2. Copia el token `sk-ant-oat01-…` que aparece y ejecuta `~/portal/poner-token.sh` (lo guarda sin mostrarlo y reinicia el chat).
- Alternativa: clave de API de pago por uso → `ANTHROPIC_API_KEY=` en `chat.env` (si está, tiene prioridad).
- Cada mensaje cuenta para los límites de uso de tu plan de Claude. Cualquiera de la red que use el chat gasta de tu cuenta.
- Modelo/esfuerzo: `CHAT_MODEL` y `CHAT_EFFORT` en `chat.env`.
- Límite: 6 mensajes/min por equipo (nginx.conf → `limit_req_zone`).
- Ver registros: `docker logs -f portal-chat`

## Reiniciar / apagar desde el portal
- Botón de encendido arriba a la derecha → **Reiniciar** o **Apagar** → pide el **PIN**.
- Lo hace el servicio `portal-energia` (systemd, en el propio servidor). Código: `energia/portal-energia.py`.
- Seguridad: solo escucha en la red Docker del portal (172.19.0.1:8099, cerrado desde la LAN); el PIN se guarda cifrado (hash) en `/etc/portal-energia/pin`; 5 fallos ⇒ bloqueo 15 min; nginx limita a 5 intentos/min.
- **Instalar o cambiar el PIN:** `sudo ~/portal/energia/instalar.sh`
- Ver registro (quién y cuándo): `journalctl -u portal-energia`
- Tras apagar, se enciende con el botón físico de la máquina.

## Notion (Docmost)
- URL: **http://192.168.1.172:3000**
- Carpeta: `~/docmost` (`docker-compose.yml` y `.env` con secretos, permisos 600)
- Contenedores: `docmost` (app), `docmost-db` (Postgres 16), `docmost-redis`
- Datos persistentes: volúmenes `docmost_storage`, `docmost_db`, `docmost_redis`
- Primer uso: abre la URL y crea la cuenta de propietario y el espacio de trabajo.
- Comandos: `cd ~/docmost && docker compose up -d` · `docker compose logs -f docmost` · `docker compose down`
- En el portal se muestra desde `services.json` (app `docmost`; icono `doc` añadido en `web/app.js`).

## Nextcloud (nube de archivos)
- URL: **http://192.168.1.172:8081** · usuario `admin`, contraseña en `~/nextcloud/.env` (`NC_ADMIN_PASS`) → `grep NC_ADMIN_PASS ~/nextcloud/.env`
- Carpeta: `~/nextcloud` (`docker-compose.yml` y `.env` con secretos, permisos 600). Copia del compose en `servicios/nextcloud/`.
- Contenedores: `nextcloud` (app, Apache), `nextcloud-cron` (tareas cada 5 min), `nextcloud-db` (Postgres 16), `nextcloud-redis`
- Datos persistentes: volúmenes `nextcloud_html` (incluye los archivos subidos), `nextcloud_db`, `nextcloud_redis`
- En el móvil/PC: app oficial de Nextcloud → servidor `http://192.168.1.172:8081`
- Comandos: `cd ~/nextcloud && docker compose up -d` · `docker compose logs -f app` · administración: `docker exec -u www-data nextcloud php occ <comando>`
- Actualizar: `cd ~/nextcloud && docker compose pull && docker compose up -d` (de versión en versión; no saltar dos grandes)
- Ojo: el disco del servidor es pequeño (~8 GB libres al instalar). Vigila el espacio en el portal.

## Syncthing (sincronizar carpetas entre equipos)
- Panel: **http://192.168.1.172:8384** · usuario y contraseña en `~/syncthing/credenciales.txt` → `cat ~/syncthing/credenciales.txt`
- Carpeta sincronizada en el servidor: **`~/sync`** (en el panel se llama `/var/syncthing/sync`)
- Configuración y claves del dispositivo: `~/syncthing/config` (privado). Copia del compose en `servicios/syncthing/`.
- Carpeta por defecto para carpetas nuevas o aceptadas: `/var/syncthing/sync` (= `~/sync`). Si al aceptar una carpeta la ruta no empieza por `/var/syncthing/sync/`, cámbiala: fuera de ahí los archivos se pierden al recrear el contenedor.
- En iPhone no hay app oficial (para el móvil usa Nextcloud). Syncthing es para PCs/Mac/Android.
- Puertos: 8384 panel · 22000 tcp/udp sincronización · 21027/udp descubrimiento en la LAN
- Emparejar un equipo: instala Syncthing en él → en el panel del servidor «Añadir dispositivo remoto» con su ID → acepta en ambos lados → comparte una carpeta (ruta en el servidor dentro de `/var/syncthing/sync/...`).
- Comandos: `cd ~/syncthing && docker compose up -d` · `docker compose logs -f`

## Plex (películas, series y música)
- Web: **http://192.168.1.172:32400/web** · Carpeta del compose: `~/plex` (copia en `servicios/plex/`).
- Tus archivos: `~/media` (dentro de Plex: `/data`). Carpetas: `Peliculas`, `Series`, `Musica`. Si usas el disco nuevo de 100 GB, `~/media` es ese disco (ver CHANGELOG).
- Primer uso: abre la web, inicia sesión con tu cuenta de Plex, y crea las bibliotecas apuntando a `/data/Peliculas`, `/data/Series`, `/data/Musica`.
- Cómo funciona: Plex escanea tus carpetas, descarga carátulas e información, y la app de Plex (móvil, TV, PC) reproduce el contenido desde el servidor. Si el dispositivo no soporta el formato, Plex lo convierte al vuelo (transcodifica), usando `~/plex/transcode`.
- Comandos: `cd ~/plex && docker compose up -d` · `docker compose logs -f`
- Recursos: usa hasta 1,5 GB de RAM. La conversión en vivo consume CPU; evítala eligiendo formatos compatibles (MP4 con H.264).
