# Draws the app icon (python3 scripts/make-icon.py assets/Taskdesk.icns | .ico | .png): a black rounded square with three white task lines, the first one with a green dot.
import os, subprocess, sys
from PIL import Image, ImageDraw
out = sys.argv[1]
S = 1024
img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
m = 100
d.rounded_rectangle([m, m, S - m, S - m], radius=185, fill=(28, 25, 23, 255))
for i, w in enumerate([520, 420, 470]):
    y = 330 + i * 150
    d.rounded_rectangle([290, y, 290 + w, y + 64], radius=32, fill=(250, 250, 248, 255 if i == 0 else 150))
d.ellipse([200, 330, 264, 394], fill=(74, 222, 128, 255))
# Windows and Linux: an .ico (the window and taskbar icon on Windows) or a .png, without macOS' iconutil.
if out.endswith('.ico'):
    img.save(out, sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    sys.exit(0)
if out.endswith('.png'):
    img.resize((512, 512), Image.LANCZOS).save(out)
    sys.exit(0)
iconset = out + '.iconset'
os.makedirs(iconset, exist_ok=True)
for s in [16, 32, 128, 256, 512]:
    img.resize((s, s), Image.LANCZOS).save(f'{iconset}/icon_{s}x{s}.png')
    img.resize((s * 2, s * 2), Image.LANCZOS).save(f'{iconset}/icon_{s}x{s}@2x.png')
subprocess.run(['iconutil', '-c', 'icns', iconset, '-o', out], check=True)
