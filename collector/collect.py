#!/usr/bin/env python3
"""Recolector de estado del servidor -> web/status.json

Uso:  collect.py                 (una pasada)
      collect.py --loop 4 --interval 15   (4 pasadas cada 15 s; ideal desde cron cada minuto)
"""
import json, os, socket, ssl, subprocess, sys, time, urllib.request
from datetime import datetime, timezone

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONFIG = os.path.join(BASE, "services.json")
OUT = os.path.join(BASE, "web", "status.json")


def sh(cmd, timeout=10):
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout).stdout.strip()
    except Exception:
        return ""


def read(path):
    try:
        with open(path) as f:
            return f.read()
    except OSError:
        return ""


def cpu_percent(sample=0.5):
    def snap():
        v = list(map(int, read("/proc/stat").splitlines()[0].split()[1:]))
        return sum(v), v[3] + v[4]
    t1, i1 = snap(); time.sleep(sample); t2, i2 = snap()
    return round(100 * (1 - (i2 - i1) / max(t2 - t1, 1)), 1)


def meminfo():
    m = {}
    for line in read("/proc/meminfo").splitlines():
        k, v = line.split(":", 1)
        m[k] = int(v.split()[0]) * 1024
    return {
        "total": m["MemTotal"], "used": m["MemTotal"] - m["MemAvailable"],
        "swap_total": m.get("SwapTotal", 0), "swap_used": m.get("SwapTotal", 0) - m.get("SwapFree", 0),
    }


def disk(path="/"):
    s = os.statvfs(path)
    total = s.f_blocks * s.f_frsize
    return {"total": total, "used": total - s.f_bavail * s.f_frsize}


def temperature():
    for zone in sorted(os.listdir("/sys/class/thermal")) if os.path.isdir("/sys/class/thermal") else []:
        t = read(f"/sys/class/thermal/{zone}/temp")
        if t.strip().isdigit():
            return round(int(t) / 1000, 1)
    return None


def primary_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]; s.close(); return ip
    except OSError:
        return None


def os_name():
    for line in read("/etc/os-release").splitlines():
        if line.startswith("PRETTY_NAME="):
            return line.split("=", 1)[1].strip('"')
    return "Linux"


def http_check(url):
    ctx = ssl.create_default_context(); ctx.check_hostname = False; ctx.verify_mode = ssl.CERT_NONE
    start = time.perf_counter()
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "portal-healthcheck"})
        with urllib.request.urlopen(req, timeout=4, context=ctx) as r:
            code = r.status
    except urllib.error.HTTPError as e:
        code = e.code
    except Exception:
        return {"up": False, "code": None, "ms": None}
    return {"up": code < 500, "code": code, "ms": round((time.perf_counter() - start) * 1000)}


def docker_containers():
    raw = sh(["docker", "ps", "-a", "--format", "{{json .}}"])
    stats_raw = sh(["docker", "stats", "--no-stream", "--format", "{{json .}}"], timeout=15)
    stats = {}
    for line in stats_raw.splitlines():
        try:
            d = json.loads(line); stats[d["Name"]] = d
        except ValueError:
            pass
    out = []
    for line in raw.splitlines():
        try:
            d = json.loads(line)
        except ValueError:
            continue
        st = stats.get(d["Names"], {})
        status = d.get("Status", "")
        health = "healthy" if "(healthy)" in status else "unhealthy" if "(unhealthy)" in status else None
        out.append({
            "name": d["Names"], "image": d["Image"], "state": d.get("State", ""),
            "status": status, "health": health, "ports": d.get("Ports", ""),
            "cpu": st.get("CPUPerc"), "mem": st.get("MemUsage"),
        })
    return out


def systemd_units(units):
    out = []
    for u in units:
        props = dict(
            line.split("=", 1) for line in
            sh(["systemctl", "show", u["unit"], "--timestamp=unix",
                "--property=ActiveState,SubState,ActiveEnterTimestamp"]).splitlines()
            if "=" in line
        )
        since = props.get("ActiveEnterTimestamp", "").lstrip("@")
        out.append({**u, "state": props.get("ActiveState", "unknown"), "sub": props.get("SubState", ""),
                    "since": int(since) if since.isdigit() else None})
    return out


def collect():
    cfg = json.load(open(CONFIG))
    apps = [{**a, **http_check(a["check"])} for a in cfg.get("apps", [])]
    load1, load5, load15 = os.getloadavg()
    data = {
        "generated": datetime.now(timezone.utc).isoformat(),
        "host": {
            "hostname": socket.gethostname(), "ip": primary_ip(), "os": os_name(),
            "kernel": os.uname().release, "uptime": int(float(read("/proc/uptime").split()[0])),
        },
        "system": {
            "cpu": cpu_percent(), "cores": os.cpu_count(), "load": [round(load1, 2), round(load5, 2), round(load15, 2)],
            "mem": meminfo(), "disk": disk("/"), "temp": temperature(),
        },
        "apps": apps,
        "containers": docker_containers(),
        "services": systemd_units(cfg.get("systemd", [])),
    }
    tmp = OUT + ".tmp"
    with open(tmp, "w") as f:
        json.dump(data, f, ensure_ascii=False)
    os.chmod(tmp, 0o644)
    os.replace(tmp, OUT)  # escritura atómica: la web nunca lee un archivo a medias


if __name__ == "__main__":
    loops, interval = 1, 15
    if "--loop" in sys.argv: loops = int(sys.argv[sys.argv.index("--loop") + 1])
    if "--interval" in sys.argv: interval = int(sys.argv[sys.argv.index("--interval") + 1])
    for i in range(loops):
        t0 = time.time()
        collect()
        if i < loops - 1:
            time.sleep(max(0, interval - (time.time() - t0)))
