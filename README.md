# Portal del servidor

Página de inicio del servidor casero (Ubuntu + Docker): muestra las apps y servicios, el estado del sistema (CPU, RAM, disco, contenedores), una mascota con chat de Claude y botones para reiniciar/apagar protegidos con PIN.

- **URL:** `http://<IP-del-servidor>:8080`
- **Guía detallada de uso y mantenimiento:** [LEEME.md](LEEME.md)
- **Historial de cambios e instalaciones:** [CHANGELOG.md](CHANGELOG.md)

## Estructura

| Ruta | Qué es |
|---|---|
| `web/` | La página: `index.html`, `styles.css`, `app.js`, `chat.js`, `power.js`, `img/` |
| `services.json` | Lista de apps y servicios systemd que se muestran |
| `collector/collect.py` | Recoge el estado del servidor y escribe `web/status.json` (cron) |
| `docker-compose.yml`, `nginx.conf` | nginx (puerto 8080) + contenedor `portal-chat` |
| `chat/` | Backend del chat de la mascota (Python + Claude Code) |
| `energia/` | Servicio systemd `portal-energia` (reiniciar/apagar con PIN) |
| `mascota/` | Imagen original y scripts para generar los PNG de la mascota |
| `servicios/` | Copias de referencia de los compose de Nextcloud, Syncthing y Docmost |
| `poner-token.sh` | Guarda el token de Claude en `chat.env` y reinicia el chat |

## Instalación desde cero

```bash
git clone <este-repo> ~/portal && cd ~/portal
cp chat.env.example chat.env && chmod 600 chat.env   # o ./poner-token.sh
docker compose up -d --build
sudo ./energia/instalar.sh                           # servicio de reinicio/apagado + PIN
```

Añadir al cron (`crontab -e`):

```
* * * * * /usr/bin/python3 -I /home/evo7/portal/collector/collect.py --loop 4 --interval 15 >/dev/null 2>>/home/evo7/portal/collector/error.log
```

## Lo que NO está en el repo (a propósito)

- `chat.env` — token/clave de Claude (usa `chat.env.example` como plantilla).
- `web/status.json`, `collector/error.log` — se generan solos.
- `*.bak-*` — copias locales.
- El PIN de energía vive solo en el servidor (`/etc/portal-energia/pin`, hash).

## Otros servicios del servidor enlazados desde el portal

- **n8n** — `:5678` (carpeta `~/n8n`)
- **Docmost (Notion)** — `:3000` (carpeta `~/docmost`)
- **Nextcloud** — `:8081` (carpeta `~/nextcloud`)
- **Plex** — `:32400` (carpeta `~/plex`, biblioteca `~/media`)
- **Syncthing** — `:8384` (carpeta `~/syncthing`, datos en `~/sync`)
