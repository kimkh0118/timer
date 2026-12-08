#!/usr/bin/env python3
# DMG 설치 창 배경 그림을 만들어요(1배·2배). 맥에서 한 번 실행해 결과 PNG를 저장소에 넣어 둬요.
#   python3 app/dmg/make-background.py
# 아이콘 위치는 settings.py와 맞춰요: 타이머 (170, 200), Applications (470, 200), 창 640×400.
from PIL import Image, ImageDraw, ImageFont
import os

HERE = os.path.dirname(os.path.abspath(__file__))
FONT = "/System/Library/Fonts/AppleSDGothicNeo.ttc"   # 0: Regular, 6: Bold (ttc 안 순서)
W, H = 640, 400

def font(size, bold=False):
    for idx in ([6, 4, 0] if bold else [0]):
        try:
            return ImageFont.truetype(FONT, size, index=idx)
        except Exception:
            pass
    return ImageFont.load_default()

def draw(scale):
    s = lambda v: int(round(v * scale))
    img = Image.new("RGB", (s(W), s(H)), (247, 247, 249))
    d = ImageDraw.Draw(img)
    # 위쪽 제목
    title = "타이머를 Applications 폴더로 끌어다 놓으세요"
    f = font(s(21), bold=True)
    tw = d.textlength(title, font=f)
    d.text(((s(W) - tw) / 2, s(44)), title, font=f, fill=(29, 29, 31))
    sub = "놓기만 하면 설치 끝 · 예전 버전이 있으면 새것으로 바뀌어요"
    f2 = font(s(13))
    d.text(((s(W) - d.textlength(sub, font=f2)) / 2, s(80)), sub, font=f2, fill=(110, 110, 115))
    # 가운데 화살표 (아이콘 사이)
    y = s(200)
    x0, x1 = s(250), s(390)
    red = (225, 37, 45)
    d.line([(x0, y), (x1 - s(14), y)], fill=red, width=s(6))
    d.polygon([(x1, y), (x1 - s(22), y - s(15)), (x1 - s(22), y + s(15))], fill=red)
    # 아래 안내 상자
    bx0, by0, bx1, by1 = s(40), s(300), s(W - 40), s(372)
    d.rounded_rectangle([bx0, by0, bx1, by1], radius=s(12), fill=(255, 255, 255), outline=(225, 225, 230), width=max(1, s(1)))
    f3 = font(s(12.5))
    lines = [
        "처음 열 때 ‘확인되지 않은 개발자’ 창이 뜨면: Finder에서 타이머를 control-클릭 → 열기",
        "끌어다 놓지 않고 여기서 타이머를 바로 열어도, 알아서 Applications로 옮겨져요",
    ]
    for i, t in enumerate(lines):
        d.text(((s(W) - d.textlength(t, font=f3)) / 2, by0 + s(14) + i * s(24)), t, font=f3, fill=(70, 70, 75))
    return img

draw(1).save(os.path.join(HERE, "background.png"), optimize=True)
draw(2).save(os.path.join(HERE, "background@2x.png"), optimize=True)
print("✓ app/dmg/background.png, background@2x.png")
