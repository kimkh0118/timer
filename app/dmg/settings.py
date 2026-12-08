# dmgbuild 설정: 설치 창(640×400)에 배경 그림과 아이콘 위치를 정해요.
#   dmgbuild -s app/dmg/settings.py -D app=build/타이머.app -D bg=build/dmg-bg.tiff "타이머 설치" build/Timer.dmg
import os
import unicodedata

application = defines["app"]                       # noqa: F821 (dmgbuild가 넣어 줘요)
appname = os.path.basename(application)

format = "UDZO"
files = [application]
symlinks = {"Applications": "/Applications"}
# Finder는 한글 이름을 NFD로 저장해서, 두 형태 모두 적어 둬요(안 그러면 아이콘이 엉뚱한 곳에 놓여요).
icon_locations = {appname: (170, 200), unicodedata.normalize("NFD", appname): (170, 200),
                  unicodedata.normalize("NFC", appname): (170, 200), "Applications": (470, 200)}

background = defines["bg"]                          # noqa: F821
window_rect = ((200, 160), (640, 422))   # 제목 줄만큼 높여서 배경 그림 400이 다 보이게
default_view = "icon-view"
show_status_bar = False
show_tab_view = False
show_toolbar = False
show_pathbar = False
show_sidebar = False
icon_size = 112
text_size = 13
