"""Backend del chat del portal: recibe mensajes del navegador y responde con Claude en streaming (SSE).

- Solo conversación: Claude NO tiene herramientas, no puede ejecutar nada en el servidor.
- Cada respuesta recibe el estado actual del servidor (status.json) como mensaje de sistema.
- La clave de API vive solo aquí (chat.env), nunca llega al navegador.
"""
import json
import os
import subprocess
import time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from zoneinfo import ZoneInfo

import anthropic

MODEL = os.environ.get("CHAT_MODEL", "claude-opus-5-5")
EFFORT = os.environ.get("CHAT_EFFORT", "low")         # chat: rápido y barato
STATUS_FILE = os.environ.get("STATUS_FILE", "/data/status.json")
MAX_MESSAGES = 30          # historial máximo enviado por petición
MAX_CHARS = 4000           # longitud máxima de cada mensaje
TZ = ZoneInfo("Atlantic/Canary")

# Una cadena vacía en el entorno taparía otras credenciales: si está vacía, la quitamos.
for _var in ("ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN"):
    if not os.environ.get(_var):
        os.environ.pop(_var, None)


def mode():
    """'api' (clave de API, SDK), 'suscripcion' (token de Claude Code) o None (sin configurar)."""
    if os.environ.get("ANTHROPIC_API_KEY"):
        return "api"
    if os.environ.get("CLAUDE_CODE_OAUTH_TOKEN"):
        return "suscripcion"
    return None

SYSTEM = """Eres Claude, el asistente que vive en el portal de inicio del servidor doméstico de tu usuario. En la página apareces como una mascota naranja pixelada con una taza de café y un portátil.

Respondes en español, con un tono cercano y claro. Es un chat pequeño en una esquina de la página: prefiere respuestas breves (unas pocas frases o una lista corta) salvo que te pidan detalle. Puedes usar Markdown sencillo: negritas, listas, `código` y bloques de código.

Contexto fijo del servidor:
- Ubuntu 26.04 en la IP fija 192.168.1.172 (DNS de Google). Zona horaria: Canarias.
- n8n (automatizaciones) en Docker con PostgreSQL, puerto 5678. Carpeta ~/n8n con backup.sh (copia diaria a las 3:00 por cron), actualizar.sh y visibilidad.sh (red | local).
- Botón de reiniciar/apagar en el portal, protegido con PIN (servicio systemd portal-energia).
- Este portal en el puerto 8080 (nginx en Docker, carpeta ~/portal). Las apps mostradas se editan en ~/portal/services.json; un recolector actualiza el estado cada 15 s por cron.

Límites: solo puedes conversar. No puedes ejecutar comandos, ver archivos ni cambiar nada en el servidor, y no recuerdas conversaciones anteriores a esta. Si te piden hacer algo en el servidor, explica los pasos o el comando exacto para que lo haga el usuario, y avisa antes de cualquier paso que borre datos o reinicie servicios. Con cada mensaje recibes el estado del servidor en ese momento: úsalo cuando pregunten por él y no inventes datos que no aparezcan."""


def gb(b):
    return f"{b / 1024 ** 3:.1f}"


def live_status():
    """Resumen compacto de status.json para dárselo a Claude como contexto."""
    d = datetime.now(TZ)
    dias = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]
    now = f"{dias[d.weekday()]} {d:%d/%m/%Y %H:%M}"
    try:
        with open(STATUS_FILE) as f:
            s = json.load(f)
    except (OSError, ValueError):
        return f"Hora actual en Canarias: {now}. No hay datos de estado del servidor disponibles ahora mismo."
    age = int(time.time() - datetime.fromisoformat(s["generated"]).timestamp())
    sysd, mem, disk = s["system"], s["system"]["mem"], s["system"]["disk"]
    apps = ", ".join(f"{a['name']} {'en línea' + (f' ({a['ms']} ms)' if a.get('ms') is not None else '') if a['up'] else 'CAÍDA'}" for a in s["apps"])
    cts = ", ".join(f"{c['name']} ({c['state']}{', ' + c['health'] if c.get('health') else ''}{', ' + c['mem'].split('/')[0].strip() if c.get('mem') else ''})" for c in s["containers"])
    down = [x["name"] for x in s["services"] if x["state"] != "active"]
    up_h = s["host"]["uptime"] // 3600
    return (
        f"Estado del servidor (datos de hace {age} s). Hora actual en Canarias: {now}.\n"
        f"- CPU {sysd['cpu']}% ({sysd['cores']} núcleos, carga {sysd['load'][0]}); RAM {gb(mem['used'])}/{gb(mem['total'])} GB; "
        f"swap {gb(mem['swap_used'])}/{gb(mem['swap_total'])} GB; disco {gb(disk['used'])}/{gb(disk['total'])} GB; encendido {up_h} h.\n"
        f"- Apps: {apps}.\n- Contenedores: {cts}.\n"
        f"- Servicios del sistema: {'todos activos' if not down else 'CAÍDOS: ' + ', '.join(down)} "
        f"({', '.join(x['name'] for x in s['services'])})."
    )


def clean_history(raw):
    """Valida el historial que manda el navegador (no confiamos en él)."""
    if not isinstance(raw, list) or not raw:
        raise ValueError("Conversación vacía")
    msgs = []
    for m in raw[-MAX_MESSAGES:]:
        if not isinstance(m, dict) or m.get("role") not in ("user", "assistant") or not isinstance(m.get("content"), str):
            raise ValueError("Formato de mensaje no válido")
        text = m["content"].strip()[:MAX_CHARS]
        if text:
            msgs.append({"role": m["role"], "content": text})
    while msgs and msgs[0]["role"] != "user":   # la API exige empezar por el usuario
        msgs.pop(0)
    if not msgs or msgs[-1]["role"] != "user":
        raise ValueError("El último mensaje debe ser tuyo")
    return msgs


def transcript(messages):
    """Claude Code en modo -p recibe un único texto: le pasamos el historial como transcripción."""
    if len(messages) == 1:
        return messages[0]["content"]
    lines = ["Historial de esta conversación en el chat del portal (de más antiguo a más reciente):", ""]
    for m in messages[:-1]:
        lines += [f"[{'Usuario' if m['role'] == 'user' else 'Claude'}]: {m['content']}", ""]
    lines += ["---", "Responde al último mensaje del usuario:", "", messages[-1]["content"]]
    return "\n".join(lines)


CLI_TIMEOUT = 180  # s


def cli_error_text(raw):
    low = raw.lower()
    if any(k in low for k in ("login", "oauth", "invalid api key", "401", "authentication", "token")):
        return ("La sesión de Claude no es válida o ha caducado. Genera un token nuevo con "
                "«docker compose run --rm chat claude setup-token» y ponlo en ~/portal/chat.env.")
    if any(k in low for k in ("usage limit", "rate limit", "429", "limit reached", "overloaded")):
        return "Has alcanzado el límite de uso de tu plan de Claude por ahora. Prueba más tarde."
    return f"Claude Code devolvió un error: {raw[:200]}"


def stream_cli(messages, emit):
    """Respuesta con la suscripción: Claude Code sin herramientas, sin MCP, sin sesiones guardadas."""
    cmd = [
        "claude", "-p",
        "--output-format", "stream-json", "--verbose", "--include-partial-messages",
        "--tools", "",                 # ninguna herramienta: solo conversa
        "--restricted",                # segunda barrera: sin herramientas que ejecuten código, ignora settings
        "--strict-mcp-config",         # sin conectores MCP
        "--disable-slash-commands",
        "--no-session-persistence",
        "--model", MODEL,
        "--effort", EFFORT,
        "--system-prompt", SYSTEM + "\n\n" + live_status(),
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                            text=True, cwd="/tmp", bufsize=1)
    deadline = time.time() + CLI_TIMEOUT
    streamed, result = False, None
    try:
        proc.stdin.write(transcript(messages))
        proc.stdin.close()
        for line in proc.stdout:
            if time.time() > deadline:
                emit({"t": "error", "text": "Claude ha tardado demasiado en responder."})
                return
            try:
                obj = json.loads(line)
            except ValueError:
                continue
            if obj.get("type") == "stream_event":
                ev = obj.get("event", {})
                if ev.get("type") == "content_block_delta" and ev.get("delta", {}).get("type") == "text_delta":
                    emit({"t": "delta", "text": ev["delta"]["text"]})
                    streamed = True
            elif obj.get("type") == "result":
                result = obj
        proc.wait(timeout=10)
        if result is None or result.get("is_error") or result.get("subtype") != "success":
            raw = (result or {}).get("result") or proc.stderr.read() or f"código {proc.returncode}"
            emit({"t": "error", "text": cli_error_text(str(raw))})
            return
        if not streamed and result.get("result"):
            emit({"t": "delta", "text": result["result"]})
        emit({"t": "done", "model": MODEL})
    finally:
        if proc.poll() is None:
            proc.kill()


class Handler(BaseHTTPRequestHandler):
    server_version = "portal-chat"

    def log_message(self, fmt, *args):  # registro corto sin contenido de los mensajes
        print(f"{self.address_string()} {fmt % args}", flush=True)

    def send_json(self, code, data):
        body = json.dumps(data).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def sse(self, payload):
        self.wfile.write(f"data: {json.dumps(payload, ensure_ascii=False)}\n\n".encode())
        self.wfile.flush()

    def do_GET(self):
        if self.path.rstrip("/") == "/api/chat/status":
            return self.send_json(200, {"ready": mode() is not None, "mode": mode(), "model": MODEL})
        self.send_json(404, {"error": "no encontrado"})

    def do_POST(self):
        if self.path.rstrip("/") != "/api/chat":
            return self.send_json(404, {"error": "no encontrado"})
        if mode() is None:
            return self.send_json(503, {"error": "El chat aún no está configurado: falta el token de Claude en ~/portal/chat.env"})
        try:
            length = int(self.headers.get("Content-Length", 0))
            if length > 200_000:
                raise ValueError("Mensaje demasiado largo")
            messages = clean_history(json.loads(self.rfile.read(length) or b"{}").get("messages"))
        except (ValueError, AttributeError) as e:
            return self.send_json(400, {"error": str(e)})

        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Accel-Buffering", "no")
        self.end_headers()

        if mode() == "suscripcion":
            try:
                stream_cli(messages, self.sse)
            except (BrokenPipeError, ConnectionResetError):
                pass  # el navegador cerró la conexión (stream_cli ya mató el proceso)
            return

        client = anthropic.Anthropic(timeout=120.0)
        try:
            # Fallback en servidor: si el modelo rechaza por un filtro de seguridad, la API reintenta con otro modelo.
            with client.beta.messages.stream(
                model=MODEL,
                max_tokens=16000,
                system=SYSTEM,
                # Estado en vivo como mensaje de sistema al final (canal de operador, no del usuario)
                messages=messages + [{"role": "system", "content": live_status()}],
                output_config={"effort": EFFORT},
                betas=["server-side-fallback-2026-07-01"],
                fallbacks="default",
            ) as stream:
                for text in stream.text_stream:
                    self.sse({"t": "delta", "text": text})
                final = stream.get_final_message()
            if final.stop_reason == "refusal":
                self.sse({"t": "notice", "text": "No puedo ayudar con esa petición."})
            elif final.stop_reason == "max_tokens":
                self.sse({"t": "notice", "text": "La respuesta se ha cortado por ser demasiado larga."})
            self.sse({"t": "done", "model": final.model})
        except anthropic.AuthenticationError:
            self.sse({"t": "error", "text": "La clave de API no es válida. Revisa ~/portal/chat.env."})
        except anthropic.PermissionDeniedError:
            self.sse({"t": "error", "text": "La clave de API no tiene permiso para este modelo."})
        except anthropic.RateLimitError:
            self.sse({"t": "error", "text": "Demasiadas peticiones o sin saldo en la cuenta de API. Prueba en un momento."})
        except anthropic.APIConnectionError:
            self.sse({"t": "error", "text": "No hay conexión con la API de Claude."})
        except anthropic.APIStatusError as e:
            self.sse({"t": "error", "text": f"Error de la API ({e.status_code}). Inténtalo de nuevo."})
        except (BrokenPipeError, ConnectionResetError):
            pass  # el navegador cerró la conexión


if __name__ == "__main__":
    modos = {"api": "clave de API (SDK)", "suscripcion": "suscripción (Claude Code)", None: "SIN configurar"}
    print(f"Chat escuchando en :8000 · modelo {MODEL} · effort {EFFORT} · modo: {modos[mode()]}", flush=True)
    ThreadingHTTPServer(("0.0.0.0", 8000), Handler).serve_forever()
