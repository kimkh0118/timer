# 안드로이드 에뮬레이터에서 Chrome으로 MOA 웹앱을 열고 홈 화면에 추가하는 과정을 녹화해요.
import subprocess, re, time, os, sys
A = "adb"; OUT = sys.argv[1]; URL = os.environ.get("WEBAPP", "https://mostopionaplus.web.app")
sh = lambda *a: subprocess.run([A, "shell", *a], capture_output=True, text=True)
def dump():
    sh("uiautomator", "dump", "/sdcard/u.xml")
    return subprocess.run([A, "exec-out", "cat", "/sdcard/u.xml"], capture_output=True, text=True).stdout
def find(labels, tries=3):
    for _ in range(tries):
        x = dump()
        for n in re.findall(r"<node [^>]*>", x):
            t = re.search(r' text="([^"]*)"', n).group(1); d = re.search(r'content-desc="([^"]*)"', n).group(1)
            if any(l == t or l == d or (l.endswith("*") and (t.startswith(l[:-1]) or d.startswith(l[:-1]))) for l in labels):
                b = list(map(int, re.findall(r"\d+", re.search(r'bounds="([^"]*)"', n).group(1))))
                return (b[0] + b[2]) // 2, (b[1] + b[3]) // 2
        time.sleep(1)
def tap(labels, tries=10):
    p = find(labels, tries)
    if not p: print("못 찾음", labels, flush=True); return False
    sh("input", "tap", str(p[0]), str(p[1])); return True
def shot(n): subprocess.run(f"{A} exec-out screencap -p > {OUT}/dbg-{n}.png", shell=True)

# 준비: 한국어로 바꾸고(root 되는 google_apis 이미지), Chrome 첫 실행 화면은 건너뛰어요(약관 화면 없이).
subprocess.run([A, "root"]); time.sleep(4); subprocess.run([A, "wait-for-device"])
sh("setprop", "persist.sys.locale", "ko-KR"); sh("stop"); time.sleep(2); sh("start")
for _ in range(90):
    time.sleep(2)
    if sh("getprop", "sys.boot_completed").stdout.strip() == "1" and "com.android.systemui" in sh("dumpsys", "window").stdout: break
time.sleep(15)
print("locale", sh("getprop", "persist.sys.locale").stdout.strip(), flush=True)
for f in ["/data/local/chrome-command-line", "/data/local/tmp/chrome-command-line"]:
    sh("sh", "-c", f'echo "_ --disable-fre --no-default-browser-check --no-first-run" > {f}; chmod 644 {f}')
sh("am", "force-stop", "com.android.chrome")
sh("am", "set-debug-app", "--persistent", "com.android.chrome")
sh("am", "start", "-a", "android.intent.action.VIEW", "-d", "about:blank", "-p", "com.android.chrome"); time.sleep(15)
print("chrome", sh("dumpsys", "package", "com.android.chrome").stdout.split("versionName=")[1].split()[0] if "versionName=" in sh("dumpsys", "package", "com.android.chrome").stdout else "?", flush=True)
shot("0-chrome")
tap(["나중에", "No thanks", "아니요"], 4); time.sleep(2)
W, H = map(int, re.findall(r"\d+", sh("wm", "size").stdout)[-2:])
sh("input", "swipe", str(W // 4), str(int(H * .91)), str(W - 20), str(int(H * .91)), "250"); time.sleep(2)
shot("0-ready")
sh("input", "keyevent", "KEYCODE_HOME"); time.sleep(3)

rec = subprocess.Popen([A, "shell", "screenrecord", "--size", "720x1600", "--bit-rate", "6000000", "/sdcard/r.mp4"])
T0 = time.time(); steps = []
mark = lambda t: steps.append(f"{round(time.time() - T0, 2)}|{t}")
time.sleep(2)
mark("1. Chrome으로 mostopionaplus.web.app 을 열어요")
sh("am", "start", "-a", "android.intent.action.VIEW", "-d", URL, "-p", "com.android.chrome"); time.sleep(9)
sh("input", "swipe", str(W // 4), str(int(H * .91)), str(W - 20), str(int(H * .91)), "250")
shot("1-open")
mark("2. 오른쪽 위 점 세 개 메뉴를 눌러요")
time.sleep(2); tap(["옵션 더보기", "More options", "Chrome 업데이트 가능, 옵션 더보기*", "옵션*"]) or sh("input", "tap", str(W - 65), "136"); time.sleep(2.5)
shot("2-menu")
mark("3. '홈 화면에 추가'를 눌러요")
time.sleep(1.5); tap(["홈 화면에 추가", "앱 설치", "Add to home screen", "Install app"]); time.sleep(3)
shot("3-dialog")
mark("4. '설치'를 누르면 끝! 설치 파일도, 권한 허용도 필요 없어요")
time.sleep(2); tap(["설치", "Install", "추가", "Add"]); time.sleep(4)
tap(["홈 화면에 추가", "Add to home screen", "자동으로 추가", "Add automatically"], 4); time.sleep(4)
shot("4-installed")
mark("5. 홈 화면의 MOA 아이콘을 누르면 앱처럼 열려요")
sh("input", "keyevent", "KEYCODE_HOME"); time.sleep(3)
if not tap(["MOA"], 4):
    sh("input", "swipe", str(W // 2), str(int(H * .8)), str(W // 2), str(int(H * .2)), "300"); time.sleep(2); tap(["MOA"], 4)
time.sleep(8); shot("5-app")
mark("END")
sh("pkill", "-INT", "screenrecord"); time.sleep(3)
try: rec.wait(timeout=15)
except Exception: rec.kill()
open(f"{OUT}/steps.txt", "w", encoding="utf-8").write("\n".join(steps) + "\n")
subprocess.run([A, "pull", "/sdcard/r.mp4", "raw.mp4"])
print("\n".join(steps))
