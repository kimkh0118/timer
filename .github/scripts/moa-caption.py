# 세로 휴대폰 영상에 한국어 자막을 얹어요: python3 moa-caption.py raw.mp4 steps.txt out.mp4 font.ttc [font-index]
import subprocess, sys
from PIL import Image, ImageDraw, ImageFont
raw, steps, out, fontp = sys.argv[1:5]; idx = int(sys.argv[5]) if len(sys.argv) > 5 else 0
s = [l.rstrip("\n").split("|", 1) for l in open(steps, encoding="utf-8") if l.strip()]
font = ImageFont.truetype(fontp, 30, index=idx); Wd = 560
args = ["ffmpeg", "-y", "-i", raw]; chain = f"[0:v]scale={Wd}:-2,fps=24[v0]"; last = "v0"
for i in range(len(s) - 1):
    a, t = s[i]; b = s[i + 1][0]
    d = ImageDraw.Draw(Image.new("RGBA", (10, 10))); lines = [""]
    for wd in t.split(" "):
        c = (lines[-1] + " " + wd).strip()
        if d.textlength(c, font=font) > Wd - 70 and lines[-1]: lines.append(wd)
        else: lines[-1] = c
    w = int(max(d.textlength(l, font=font) for l in lines)); h = 44 * len(lines) + 18
    img = Image.new("RGBA", (w + 40, h), (0, 0, 0, 185)); dr = ImageDraw.Draw(img)
    for k, l in enumerate(lines): dr.text((20, 9 + 44 * k), l, font=font, fill="white")
    img.save(f"cap{i}.png"); args += ["-i", f"cap{i}.png"]
    chain += f";[{last}][{i + 1}:v]overlay=(W-w)/2:H-h-110:enable='between(t,{a},{b})'[v{i + 1}]"; last = f"v{i + 1}"
args += ["-filter_complex", chain, "-map", f"[{last}]", "-t", s[-1][0], "-c:v", "libx264", "-crf", "28", "-preset", "slow",
         "-pix_fmt", "yuv420p", "-an", "-movflags", "+faststart", out]
subprocess.run(args, check=True)
