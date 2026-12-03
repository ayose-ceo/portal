from PIL import Image
im = Image.open("/src/original.png").convert("RGB")
W, H = im.size; px = im.load()
print("size", W, H, "corners", px[0,0], px[W-1,H-1])
# dark pixels (eyes) in face area
dark = [(x,y) for y in range(380,560) for x in range(400,880) if sum(px[x,y]) < 150]
for name, pts in (("izq", [p for p in dark if p[0] < 640]), ("der", [p for p in dark if p[0] >= 640])):
    xs=[p[0] for p in pts]; ys=[p[1] for p in pts]
    print(name, "x", min(xs), max(xs), "y", min(ys), max(ys), "n", len(pts))
for p in [(600,470),(520,520),(760,520),(640,420),(500,470)]: print("color", p, px[p])
# non-white bbox
nw = [(x,y) for y in range(0,H,2) for x in range(0,W,2) if min(px[x,y]) < 235]
xs=[p[0] for p in nw]; ys=[p[1] for p in nw]; print("bbox", min(xs), min(ys), max(xs), max(ys))
