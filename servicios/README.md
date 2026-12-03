# Otros servicios del servidor

Copia de referencia de los `docker-compose.yml` de los servicios que enlaza el portal. **Se ejecutan desde su propia carpeta** (`~/nextcloud`, `~/syncthing`, `~/docmost`), no desde aquí: si cambias uno allí, vuelve a copiarlo aquí.

Los secretos (`.env`, `credenciales.txt`, `config/` de Syncthing) **no están en el repo**: usa los `.env.example` como plantilla.

| Servicio | Carpeta | Puerto | Para qué |
|---|---|---|---|
| Nextcloud | `~/nextcloud` | 8081 | Nube propia: archivos, fotos, calendario, contactos |
| Syncthing | `~/syncthing` | 8384 (panel), 22000, 21027/udp | Sincroniza carpetas entre equipos; datos en `~/sync` |
| Docmost («Notion») | `~/docmost` | 3000 | Documentos y wiki |
