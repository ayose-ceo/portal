from PIL import Image, ImageDraw
from collections import deque

SRC, OUT = "/src/original.png", "/out"
BODY = (254, 132, 85, 255)
EYES = [(462, 566), (700, 804)]          # columnas de cada ojo
EYE_Y = (447, 502)                       # filas de los ojos

im = Image.open(SRC).convert("RGBA")
W, H = im.size
px = im.load()

# 1) Fondo transparente: relleno desde los bordes solo sobre blanco conectado
def near_white(c): return min(c[:3]) >= 232
seen = bytearray(W * H)
q = deque([(x, y) for x in range(W) for y in (0, H - 1)] + [(x, y) for y in range(H) for x in (0, W - 1)])
while q:
    x, y = q.popleft()
    i = y * W + x
    if seen[i]: continue
    seen[i] = 1
    c = px[x, y]
    if not near_white(c): continue
    # suaviza borde: casi-blanco -> semitransparente
    px[x, y] = (c[0], c[1], c[2], 0)
    for nx, ny in ((x+1, y), (x-1, y), (x, y+1), (x, y-1)):
        if 0 <= nx < W and 0 <= ny < H and not seen[ny * W + nx]:
            q.append((nx, ny))

bbox = im.getbbox()
pad = 20
box = (max(0, bbox[0]-pad), max(0, bbox[1]-pad), min(W, bbox[2]+pad), min(H, bbox[3]+pad))

# 2) Frame de parpadeo: borra los "^" y dibuja ojos cerrados "—"
blink = im.copy()
d = ImageDraw.Draw(blink)
for x0, x1 in EYES:
    d.rectangle([x0 - 12, EYE_Y[0] - 12, x1 + 12, EYE_Y[1] + 12], fill=BODY)
    d.rectangle([x0 + 2, 478, x1 - 2, 500], fill=(3, 0, 0, 255))

for name, img in (("mascota.png", im), ("mascota-parpadeo.png", blink)):
    img.crop(box).save(f"{OUT}/{name}", optimize=True)
print("recorte", box, "->", box[2]-box[0], "x", box[3]-box[1])
