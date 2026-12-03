#!/usr/bin/python3 -I
"""Servicio de energía del portal: reinicia o apaga el servidor si el PIN es correcto.

- Escucha SOLO en la IP del puente Docker del portal (172.19.0.1:8099) y solo acepta
  conexiones que vengan de esa red (el contenedor nginx). Desde la LAN no se llega.
- El PIN se guarda como hash PBKDF2 en /etc/portal-energia/pin (root, 600). Nunca en claro.
- 5 PIN fallidos seguidos => bloqueo de 15 minutos (para todos).
- La orden se ejecuta 3 s después de responder, para que la página reciba la confirmación.
Se instala con energia/instalar.sh (como root, vía systemd).
"""
import hashlib
import hmac
import ipaddress
import json
import os
import socket
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

BIND = os.environ.get("ENERGIA_BIND", "172.19.0.1")
PORT = int(os.environ.get("ENERGIA_PORT", "8099"))
ALLOWED = ipaddress.ip_network(os.environ.get("ENERGIA_ALLOWED", "172.19.0.0/16"))
PIN_FILE = os.environ.get("ENERGIA_PIN_FILE", "/etc/portal-energia/pin")
DRY_RUN = os.environ.get("ENERGIA_DRY_RUN") == "1"   # pruebas: no ejecuta nada
MAX_FAILS, LOCK_SECONDS, DELAY = 5, 15 * 60, 3
ACTIONS = {"reboot": "reiniciar", "poweroff": "apagar"}

state = {"fails": 0, "locked_until": 0.0, "pending": None}
lock = threading.Lock()


def hash_pin(pin, salt=None, iterations=300_000):
    salt = salt or os.urandom(16)
    dk = hashlib.pbkdf2_hmac("sha256", pin.encode(), salt, iterations)
    return f"pbkdf2_sha256${iterations}${salt.hex()}${dk.hex()}"


def read_hash():
    try:
        with open(PIN_FILE, encoding="utf-8") as f:
            return f.read().strip() or None
    except OSError:
        return None


def check_pin(pin, stored):
    try:
        algo, it, salt, want = stored.split("$")
        assert algo == "pbkdf2_sha256"
        got = hashlib.pbkdf2_hmac("sha256", pin.encode(), bytes.fromhex(salt), int(it)).hex()
        return hmac.compare_digest(got, want)
    except Exception:
        return False


def execute(action):
    print(f"Ejecutando: systemctl {action}" + (" (SIMULADO)" if DRY_RUN else ""), flush=True)
    if not DRY_RUN:
        subprocess.run(["/usr/bin/systemctl", action], check=False)


class Handler(BaseHTTPRequestHandler):
    server_version = "portal-energia"
    sys_version = ""

    def log_message(self, fmt, *args):
        pass  # registramos solo lo importante

    def send_json(self, code, obj):
        data = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def allowed(self):
        try:
            return ipaddress.ip_address(self.client_address[0]) in ALLOWED
        except ValueError:
            return False

    def who(self):
        return self.headers.get("X-Real-IP", "?")

    def do_GET(self):
        if not self.allowed():
            return self.send_json(403, {"error": "Prohibido"})
        if self.path != "/api/power/status":
            return self.send_json(404, {"error": "No encontrado"})
        with lock:
            left = max(0, int(state["locked_until"] - time.time()))
            pending = state["pending"]
        self.send_json(200, {"configured": bool(read_hash()), "locked_seconds": left, "pending": pending})

    def do_POST(self):
        if not self.allowed():
            return self.send_json(403, {"error": "Prohibido"})
        if self.path != "/api/power":
            return self.send_json(404, {"error": "No encontrado"})
        try:
            n = int(self.headers.get("Content-Length", "0"))
            if not 0 < n <= 1024:
                raise ValueError
            body = json.loads(self.rfile.read(n))
            action, pin = body.get("action"), body.get("pin")
            if action not in ACTIONS or not isinstance(pin, str) or not 1 <= len(pin) <= 64:
                raise ValueError
        except Exception:
            return self.send_json(400, {"error": "Petición no válida."})

        stored = read_hash()
        if not stored:
            return self.send_json(503, {"error": "No hay PIN configurado. En el servidor ejecuta: sudo ~/portal/energia/instalar.sh"})

        with lock:
            now = time.time()
            if state["pending"]:
                return self.send_json(409, {"error": f"Ya se está ejecutando: {ACTIONS[state['pending']]}."})
            if now < state["locked_until"]:
                mins = int((state["locked_until"] - now) // 60) + 1
                return self.send_json(429, {"error": f"Demasiados PIN incorrectos. Bloqueado {mins} min.", "locked_seconds": int(state["locked_until"] - now)})
            if not check_pin(pin, stored):
                state["fails"] += 1
                left = MAX_FAILS - state["fails"]
                print(f"PIN incorrecto desde {self.who()} ({state['fails']}/{MAX_FAILS}) para {action}", flush=True)
                if left <= 0:
                    state["fails"], state["locked_until"] = 0, now + LOCK_SECONDS
                    return self.send_json(429, {"error": "PIN incorrecto. Demasiados intentos: bloqueado 15 min.", "locked_seconds": LOCK_SECONDS})
                return self.send_json(403, {"error": f"PIN incorrecto. Te quedan {left} intento{'s' if left != 1 else ''}."})
            state["fails"] = 0
            state["pending"] = action

        print(f"Orden aceptada desde {self.who()}: {action} en {DELAY} s", flush=True)
        self.send_json(202, {"ok": True, "action": action, "in_seconds": DELAY})

        def later():
            execute(action)
            if DRY_RUN:
                with lock:
                    state["pending"] = None
        threading.Timer(DELAY, later).start()


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def server_bind(self):
        # IP_FREEBIND: poder escuchar en la IP del puente Docker aunque aún no exista al arrancar
        self.socket.setsockopt(socket.IPPROTO_IP, getattr(socket, "IP_FREEBIND", 15), 1)
        super().server_bind()


if __name__ == "__main__":
    print(f"portal-energia escuchando en {BIND}:{PORT} · PIN {'configurado' if read_hash() else 'SIN configurar'}"
          + (" · MODO PRUEBA" if DRY_RUN else ""), flush=True)
    Server((BIND, PORT), Handler).serve_forever()
