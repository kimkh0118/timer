import Carbon.HIToolbox
import Cocoa
import WebKit

// 타이머 — 작은 맥용 타이머 앱
// 화면은 index.html(웹)로 그리고, 창 고정·알람·소리 같은 맥 기능은 여기서 맡아요.

/// 자동 점검 모드: `Timer --smoke-test[=write|read] [--smoke-store=이름]`
/// 화면을 띄워 핵심 동작을 확인하고 결과(JSON)를 출력한 뒤 끝나요. 사용자 설정·단축키·창 위치는 건드리지 않아요.
let launchedAt = Date()
var launchMs = 0, commitMs = 0
let smokeArg = CommandLine.arguments.first { $0.hasPrefix("--smoke-test") }
let smokeMode: String? = smokeArg.map { $0.contains("=") ? String($0.split(separator: "=", maxSplits: 1)[1]) : "check" }
let smokeStore = CommandLine.arguments.first { $0.hasPrefix("--smoke-store=") }.map { String($0.dropFirst("--smoke-store=".count)) }

/// 전역 단축키 표: 번호는 shortcuts.js의 GLOBAL_KEYS.id와 같아요(테스트가 맞는지 확인해요).
let hotkeyTable: [(UInt32, Int)] = [(1, kVK_ANSI_S), (2, kVK_ANSI_R), (3, kVK_UpArrow), (4, kVK_DownArrow), (5, kVK_ANSI_M), (6, kVK_ANSI_P), (7, kVK_ANSI_U), (8, kVK_LeftArrow), (9, kVK_RightArrow)]
/// 보조 키: ⌃⌥⇧= (+ 글자 그대로), 숫자 패드 +/−. 실패해도 도움말엔 표시하지 않아요.
let hotkeyExtra: [(UInt32, Int, Int)] = [(3, kVK_ANSI_Equal, 0), (3, kVK_ANSI_Equal, shiftKey), (4, kVK_ANSI_Minus, 0), (3, kVK_ANSI_KeypadPlus, 0), (4, kVK_ANSI_KeypadMinus, 0)]
/// 다른 앱이 이미 쓰고 있어서 등록하지 못한 전역 단축키 번호(도움말에 표시)
var hotkeyFailed: [UInt32] = []

/// 패널 창: 압정(항상 위에)을 켜면 다른 앱의 전체 화면 위에도 뜰 수 있어요.
final class MainPanel: NSPanel {
    override init(contentRect: NSRect, styleMask style: NSWindow.StyleMask, backing: NSWindow.BackingStoreType, defer flag: Bool) {
        // "눌러도 앱을 활성화하지 않음"은 창을 만드는 순간에 넣어야 맥이 지켜 줘요(나중에 넣으면 무시돼요).
        super.init(contentRect: contentRect, styleMask: style.union(.nonactivatingPanel), backing: backing, defer: flag)
        hidesOnDeactivate = false
        isFloatingPanel = false
        // 눌러도 다른 앱(예: PPT)의 포커스를 뺏지 않아요. 키보드가 필요할 때만 잠깐 가져와요.
        becomesKeyOnlyIfNeeded = true
    }
    /// 창이 키보드를 가져도 되는 때만 true. 평소엔 false라서, 버튼을 눌러도 PPT 같은 다른 앱이 키보드를 계속 가져요.
    /// (시간 직접 입력할 때, 또는 ⌘Tab·Dock으로 타이머 앱을 앞으로 불렀을 때만 true)
    var allowKey = false
    override var canBecomeKey: Bool { allowKey }
    /// 허락 없이 키보드를 받게 되면(어떤 이유로든) 바로 원래 앱에 돌려줘요.
    var onUnwantedKey: (() -> Void)?
    override func becomeKey() {
        super.becomeKey()
        if !allowKey { DispatchQueue.main.async { [weak self] in self?.onUnwantedKey?() } }
    }
    override var canBecomeMain: Bool { true }
    // 패널은 기본으로 Esc를 누르면 창이 닫혀요. Esc는 화면(설정 닫기·알람 끄기)에서 쓰도록 막아요.
    override func cancelOperation(_ sender: Any?) {}
}

/// 창 위쪽 띠: 여기를 끌면 창이 움직여요(오른쪽 버튼 자리는 비워 둬요).
final class DragStrip: NSView {
    override var mouseDownCanMoveWindow: Bool { true }
    weak var web: WKWebView?
    override func mouseDown(with event: NSEvent) {
        web?.evaluateJavaScript("window.__closeSheet && window.__closeSheet()")
        window?.orderFrontRegardless()      // 다른 앱 창 뒤에 있어도 끄는 동안 맨 앞에
        window?.performDrag(with: event)
    }
}

/// 창이 비활성일 때도 첫 클릭이 바로 버튼에 먹히게 해요.
final class ClickWebView: WKWebView {
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    /// 버튼을 눌러도 창이 키보드 포커스를 가져가지 않게 해요.
    override var needsPanelToBecomeKey: Bool { false }
    /// 누르는 순간의 이벤트를 기억해 둬요. 화면이 "빈 곳을 눌렀어요"라고 알려 주면 그걸로 창을 끌어요.
    /// (마우스를 움직일 때 미리 알려 주던 방식은, 포커스가 없을 때 움직임이 안 와서 버튼 클릭이 끌기로 바뀌곤 했어요)
    private(set) var lastDown: NSEvent?
    override func mouseDown(with event: NSEvent) {
        lastDown = event
        super.mouseDown(with: event)
    }
    func dragFromLastDown() {
        guard let e = lastDown, NSEvent.pressedMouseButtons & 1 != 0 else { return }
        lastDown = nil
        window?.orderFrontRegardless()
        window?.performDrag(with: e)
    }
}

/// 다른 앱에 키보드를 돌려줄 때, 마우스 버튼을 다 뗀 다음에 돌려줘요.
/// (누르는 중에 앱이 바뀌면 타이머 버튼 클릭이 완성되지 않아서 가끔 안 눌린 것처럼 돼요)
/// 시간 입력 중이면 true: 이때는 키보드를 다른 앱에 돌려주지 않아요.
var timerWantsKey = false
func activateAfterMouseUp(_ app: NSRunningApplication, waited: Int = 0) {
    if NSEvent.pressedMouseButtons & 1 != 0 && waited < 100 {      // 최대 약 3초까지 기다려요
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.03) { activateAfterMouseUp(app, waited: waited + 1) }
        return
    }
    // 마우스를 뗀 직후 클릭이 화면에 전달될 틈을 조금 줘요.
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) {
        // 두 번 눌러 시간 입력을 연 경우: 첫 번째 클릭이 예약한 '키보드 돌려주기'를 취소해요.
        guard !app.isTerminated, !timerWantsKey else { return }
        if #available(macOS 14.0, *) { app.activate() } else { app.activate(options: []) }
        // 키보드만 돌려주고 창 순서는 그대로: 그 앱이 앞으로 오면서 타이머를 덮지 않게 다시 올려요.
        for delay in [0.0, 0.08, 0.25] {
            DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
                for w in NSApp.windows where w is MainPanel && w.isVisible { w.orderFrontRegardless() }
            }
        }
    }
}

/// 엔딩 크레딧: 화면 전체를 덮는 검은 창에 credits.html을 띄워요.
final class CreditsWindow: NSWindow {
    override var canBecomeKey: Bool { true }      // 아무 키나 눌러 닫을 수 있게
}
final class Credits: NSObject, WKScriptMessageHandler {
    private var window: NSWindow?
    private var returnTo: NSRunningApplication?
    func show(volume: Double, version: String) {
        guard window == nil, let screen = NSScreen.main,
              let url = Bundle.main.url(forResource: "credits", withExtension: "html") else { return }
        let front = NSWorkspace.shared.frontmostApplication
        if front?.processIdentifier != ProcessInfo.processInfo.processIdentifier { returnTo = front }
        let w = CreditsWindow(contentRect: screen.frame, styleMask: [.borderless], backing: .buffered, defer: false)
        w.level = NSWindow.Level(rawValue: NSWindow.Level.screenSaver.rawValue + 1)   // 고정한 타이머보다 위
        w.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        w.backgroundColor = .black
        w.isOpaque = true
        w.isReleasedWhenClosed = false
        let cfg = WKWebViewConfiguration()
        cfg.mediaTypesRequiringUserActionForPlayback = []
        cfg.userContentController.add(self, name: "cr")
        let web = WKWebView(frame: w.contentRect(forFrameRect: w.frame), configuration: cfg)
        web.autoresizingMask = [.width, .height]
        var comps = URLComponents(url: url, resolvingAgainstBaseURL: false)!
        comps.queryItems = [URLQueryItem(name: "vol", value: String(volume)), URLQueryItem(name: "ver", value: version)]
        web.loadFileURL(comps.url!, allowingReadAccessTo: url.deletingLastPathComponent())
        w.contentView = web
        w.alphaValue = 0
        w.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        w.makeFirstResponder(web)
        NSAnimationContext.runAnimationGroup { $0.duration = 0.8; w.animator().alphaValue = 1 }
        window = w
    }
    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) { close() }
    func close() {
        guard let w = window else { return }
        window = nil
        (w.contentView as? WKWebView)?.configuration.userContentController.removeScriptMessageHandler(forName: "cr")
        w.orderOut(nil)
        w.contentView = nil
        if let app = returnTo, !app.isTerminated { returnTo = nil; activateAfterMouseUp(app) }
    }
}

private let slideApps = ["keynote", "pages", "powerpoint"]
/// 버전마다 앱 이름표(com.apple.iWork.Keynote, com.apple.Keynote…)가 달라서 이름이 들어 있는지만 봐요.
private func isSlideApp(_ id: String) -> Bool { slideApps.contains { id.lowercased().contains($0) } }
func slideshowRunning() -> Bool {
    guard let app = NSWorkspace.shared.frontmostApplication, let id = app.bundleIdentifier, isSlideApp(id),
          let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] else { return false }
    // 슬라이드쇼 = 보통 창보다 높은 층에서 화면 하나를 통째로 덮은 창
    return list.contains { w in
        guard (w[kCGWindowOwnerPID as String] as? Int32) == app.processIdentifier, (w[kCGWindowLayer as String] as? Int ?? 0) > 0,
              let d = w[kCGWindowBounds as String] as? NSDictionary, let r = CGRect(dictionaryRepresentation: d as CFDictionary) else { return false }
        // 노치·외부 화면에서는 크기가 조금 다를 수 있어서, 화면 대부분을 덮으면 슬라이드쇼로 봐요.
        return NSScreen.screens.contains { r.width >= $0.frame.width * 0.9 && r.height >= $0.frame.height * 0.75 }
    }
}

/// DMG 창이나 다운로드·바탕화면에서 바로 켜면, 응용 프로그램 폴더로 알아서 옮기고 거기서 다시 켜요.
/// (설치 창에서 Applications로 끌어다 놓는 걸 몰라도 돼요. DMG도 알아서 꺼내요.)
enum Mover {
    static func moveIfNeeded() -> Bool {
        let src = Bundle.main.bundlePath, home = NSHomeDirectory(), fm = FileManager.default
        if src.hasPrefix("/Applications/") || src.hasPrefix(home + "/Applications/") { return false }
        if src.contains("/build/") { return false }                       // 개발용 빌드는 그대로
        let fromDmg = src.hasPrefix("/Volumes/")
        let translocated = src.contains("/AppTranslocation/")
        let loose = src.hasPrefix(home + "/Downloads/") || src.hasPrefix(home + "/Desktop/")
        guard fromDmg || translocated || loose else { return false }
        // /Applications에 쓸 수 없으면 내 계정의 응용 프로그램 폴더로(관리자 암호 없이)
        var dir = "/Applications"
        if !fm.isWritableFile(atPath: dir) {
            dir = home + "/Applications"
            try? fm.createDirectory(atPath: dir, withIntermediateDirectories: true)
        }
        let dest = dir + "/" + (src as NSString).lastPathComponent
        let parts = src.split(separator: "/")
        let volume = fromDmg && parts.count >= 2 ? "/Volumes/" + parts[1] : ""
        // 다운로드·바탕화면에 남은 받은 사본은 지워요(옮기기처럼). 격리 실행이면 원래 자리를 이름으로 찾아요.
        let name = (src as NSString).lastPathComponent
        var leftovers: [String] = []
        if loose && !translocated { leftovers.append(src) }
        if translocated {
            for d in [home + "/Downloads/", home + "/Desktop/"] where fm.fileExists(atPath: d + name) {
                if Bundle(path: d + name)?.bundleIdentifier == Bundle.main.bundleIdentifier { leftovers.append(d + name) }
            }
        }
        // 예전 버전이 켜져 있으면 끄고 새것으로 바꿔요.
        var pids = [String(ProcessInfo.processInfo.processIdentifier)]
        if let id = Bundle.main.bundleIdentifier {
            for other in NSRunningApplication.runningApplications(withBundleIdentifier: id) where other != .current {
                pids.append(String(other.processIdentifier)); other.terminate()
            }
        }
        let script = """
        for pid in $2; do n=0; while kill -0 "$pid" 2>/dev/null; do sleep 0.2; n=$((n+1)); [ $n -gt 50 ] && kill -9 "$pid" 2>/dev/null; done; done
        rm -rf "$1.moving"
        ditto "$0" "$1.moving" || { open "$0"; exit 1; }
        rm -rf "$1" && mv "$1.moving" "$1"
        xattr -dr com.apple.quarantine "$1" 2>/dev/null || true
        DEST="$1"; VOL="$3"
        shift 3; for f in "$@"; do [ -n "$f" ] && [ "$f" != "$DEST" ] && rm -rf "$f"; done
        open "$DEST"
        [ -n "$VOL" ] && hdiutil detach "$VOL" -quiet
        exit 0
        """
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/bin/bash")
        p.arguments = ["-c", script, src, dest, pids.joined(separator: " "), volume] + leftovers
        do { try p.run() } catch { return false }
        NSApp.terminate(nil)
        return true
    }
}

/// 새 버전을 받아서 지금 앱 자리에 바꿔 넣고 다시 켜요.
final class Updater {
    private var process: Process?
    private func tell(_ web: WKWebView?, _ text: String) {
        web?.evaluateJavaScript("window.__updateState && window.__updateState('\(text)')")
    }
    func run(_ web: WKWebView?) {
        guard process == nil else { return }
        let dest = Bundle.main.bundlePath, fm = FileManager.default
        // 쓸 수 없는 곳(DMG 안, 격리된 위치 등)에서 켰으면 내려받는 페이지를 열어요.
        guard !dest.contains("/AppTranslocation/"), fm.isWritableFile(atPath: dest),
              fm.isWritableFile(atPath: (dest as NSString).deletingLastPathComponent) else {
            NSWorkspace.shared.open(URL(string: "https://github.com/kimkh0118/timer/releases/latest")!)
            return tell(web, "내려받는 페이지를 열었어요")
        }
        let tmp = NSTemporaryDirectory() + "timer-update-" + UUID().uuidString
        let get = """
        set -e
        mkdir -p "$0"
        curl -fsSL --max-time 180 https://github.com/kimkh0118/timer/releases/latest/download/Timer.zip -o "$0/Timer.zip"
        ditto -x -k "$0/Timer.zip" "$0/out"
        NEW="$0/out/타이머.app"
        codesign --verify --deep "$NEW"
        [ "$(defaults read "$NEW/Contents/Info" CFBundleIdentifier)" = "local.kkh.timer" ]
        xattr -dr com.apple.quarantine "$NEW" 2>/dev/null || true
        """
        let p = shell(get, [tmp])
        p.terminationHandler = { [weak self, weak web] done in
            DispatchQueue.main.async {
                self?.process = nil
                guard done.terminationStatus == 0 else {
                    try? fm.removeItem(atPath: tmp)
                    self?.tell(web, "업데이트하지 못했어요. 인터넷을 확인해 주세요"); return
                }
                // 앱이 꺼진 뒤 바꿔 넣고 다시 켜요. 실패하면 예전 앱을 되돌려요.
                let swap = """
                while kill -0 "$2" 2>/dev/null; do sleep 0.2; done
                mv "$1" "$0/old.app" || exit 1
                if ditto "$0/out/타이머.app" "$1"; then :; else rm -rf "$1"; mv "$0/old.app" "$1"; fi
                open "$1"
                rm -rf "$0"
                """
                let s = self?.shell(swap, [tmp, dest, String(ProcessInfo.processInfo.processIdentifier)])
                do { try s?.run(); NSApp.terminate(nil) } catch { self?.tell(web, "업데이트하지 못했어요") }
            }
        }
        do { try p.run(); process = p } catch { tell(web, "업데이트하지 못했어요") }
    }
    private func shell(_ script: String, _ args: [String]) -> Process {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/bin/bash")
        p.arguments = ["-c", script] + args
        return p
    }
}

final class Bridge: NSObject, WKScriptMessageHandler {
    weak var web: WKWebView?
    weak var window: NSWindow?
    var onTop = false
    private var alarm: Timer?
    private var tickTimers: [Timer] = []
    private var activity: NSObjectProtocol?
    private var sound: NSSound?
    private var normalFrame: NSRect?
    private var previousApp: NSRunningApplication?
    /// 시간 직접 입력 중(키보드가 필요함)
    var wantsKey = false
    let credits = Credits()
    let updater = Updater()

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let b = message.body as? [String: Any], let type = b["type"] as? String else { return }
        switch type {
        case "onTop":
            onTop = b["on"] as? Bool ?? false
            applyTopLevel()
        case "startDrag":
            (web as? ClickWebView)?.dragFromLastDown()
        case "pickColor":
            // 스포이드: 화면 아무 곳의 색을 집어서 #RRGGBB로 돌려줘요(취소하면 null).
            NSColorSampler().show { [weak self] c in
                var arg = "null"
                if let c = c?.usingColorSpace(.sRGB) {
                    let h = { (v: CGFloat) in String(format: "%02X", Int((max(0, min(1, v)) * 255).rounded())) }
                    arg = "'#\(h(c.redComponent))\(h(c.greenComponent))\(h(c.blueComponent))'"
                }
                self?.web?.evaluateJavaScript("window.__pickedColor && window.__pickedColor(\(arg))")
            }
        case "fitHeight":
            fitHeight(b["h"] as? Double)
        case "compact":
            setCompact(b["on"] as? Bool ?? false)
        case "alarm":
            scheduleAlarm(at: b["at"] as? Double, ticks: b["ticks"] as? [Double] ?? [])
        case "needKey":
            // 시간 직접 입력처럼 키보드가 필요할 때만: 지금 앞에 있던 앱을 기억하고 키보드를 잠깐 가져와요.
            let front = NSWorkspace.shared.frontmostApplication
            if front?.processIdentifier != ProcessInfo.processInfo.processIdentifier { previousApp = front }
            wantsKey = true; timerWantsKey = true
            (window as? MainPanel)?.allowKey = true
            window?.makeKey()
            // 혹시 다른 앱이 키보드를 가져가도 입력하는 동안은 다시 받아요.
            for d in [0.1, 0.3, 0.6] {
                DispatchQueue.main.asyncAfter(deadline: .now() + d) { [weak self] in
                    guard timerWantsKey, let w = self?.window else { return }
                    (w as? MainPanel)?.allowKey = true
                    if !w.isKeyWindow { w.makeKey() }
                }
            }
        case "releaseKey":
            wantsKey = false; timerWantsKey = false
            if !NSApp.isActive { (window as? MainPanel)?.allowKey = false; window?.resignKey() }
            // 입력이 끝나면 키보드를 원래 앱(PPT 등)에 돌려줘요.
            if let prev = previousApp, !NSApp.isActive {
                previousApp = nil
                activateAfterMouseUp(prev)
            }
            previousApp = nil
        case "credits":
            credits.show(volume: b["vol"] as? Double ?? 0.6,
                         version: Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "")
        case "busy":
            setBusy(b["on"] as? Bool ?? false)
        case "badge":
            NSApp.dockTile.badgeLabel = b["text"] as? String
        case "play":
            play(b["name"] as? String ?? "Glass", loop: b["loop"] as? Bool ?? false, volume: Float(b["vol"] as? Double ?? 1))
        case "volume":
            sound?.volume = Float(max(0, min(1, b["vol"] as? Double ?? 0)))
        case "stopSound":
            sound?.stop(); sound = nil
        case "update":
            updater.run(web)
        case "alarmOff":
            stopBounce()
        case "finish":
            stopBounce()
            attention = NSApp.requestUserAttention(.criticalRequest)
            NSApp.dockTile.badgeLabel = "!"
            if let w = window {
                if w.isMiniaturized { w.deminiaturize(nil) }
                if !w.isVisible { w.orderFrontRegardless() }
            }
        default: break
        }
    }

    /// Dock 아이콘 뛰기를 멈춰요. 타이머 버튼은 앱을 앞으로 부르지 않아서 직접 멈춰야 해요.
    private var attention: Int?
    private func stopBounce() {
        if let a = attention { NSApp.cancelUserAttentionRequest(a); attention = nil }
    }

    /// 압정 켜면 모든 데스크탑·전체 화면 위에 떠 있고, 끄면 보통 창이에요.
    func applyTopLevel() {
        guard let w = window else { return }
        if onTop {
            w.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
            // 키노트 같은 발표 화면은 .floating보다 위라서 더 높게 올려요.
            // 설정을 여는 동안은 목록·색상 고르기·파일 선택 창이 가려지지 않게 낮춰요.
            // (발표 중에는 슬라이드 뒤로 숨지 않을 만큼만 낮춰요)
            w.level = !sheetOpen ? .screenSaver : slideshowRunning() ? NSWindow.Level(rawValue: 100) : .floating
            if w.isVisible { w.orderFrontRegardless() }
        } else {
            w.collectionBehavior = []
            w.level = .normal
        }
    }

    /// 간소화: 화면 오른쪽 위 작은 창으로 줄이고, 다시 누르면 원래대로.
    func setCompact(_ on: Bool) {
        guard let w = window else { return }
        if on {
            guard normalFrame == nil else { return }
            normalFrame = w.frame
            w.contentMinSize = NSSize(width: 240, height: 110)
            w.styleMask.remove(.resizable)
            let size = NSSize(width: 280, height: 120)
            let vf = (w.screen ?? NSScreen.main)?.visibleFrame ?? w.frame
            var origin = NSPoint(x: vf.maxX - size.width - 20, y: vf.maxY - size.height - 20)
            if let a = UserDefaults.standard.array(forKey: "compactOrigin") as? [Double], a.count == 2 {
                let r = NSRect(x: a[0], y: a[1], width: size.width, height: size.height)
                if NSScreen.screens.contains(where: { $0.visibleFrame.intersects(r.insetBy(dx: 40, dy: 40)) }) { origin = r.origin }
            }
            w.setFrame(NSRect(origin: origin, size: size), display: true, animate: true)
        } else {
            guard let nf = normalFrame else { return }
            UserDefaults.standard.set([Double(w.frame.minX), Double(w.frame.minY)], forKey: "compactOrigin")
            normalFrame = nil
            w.styleMask.insert(.resizable)
            w.contentMinSize = NSSize(width: 360, height: 300)
            w.setFrame(nf, display: true, animate: true)
        }
        applyTopLevel()
    }

    var restoreFrame: NSRect? {
        if let nf = normalFrame { return nf }
        guard let sf = sheetFrame, let cur = window?.frame else { return nil }
        return NSRect(x: cur.minX, y: cur.maxY - sf.height, width: cur.width, height: sf.height)
    }

    /// 화면을 새로 불러오기 전에 예전 알람·상태를 깨끗이 지워요.
    func resetForReload() {
        scheduleAlarm(at: nil, ticks: []); stopAll(); stopBounce()
        wantsKey = false; previousApp = nil
        setCompact(false); fitHeight(nil)
    }

    /// 설정 창이 다 보이도록 창을 잠깐 아래로 늘렸다가, 닫으면 원래 크기로 돌려요.
    private var sheetFrame: NSRect?
    private var sheetOpen = false
    func fitHeight(_ h: Double?) {
        if sheetOpen != (h != nil) { sheetOpen = h != nil; applyTopLevel() }
        guard let w = window, normalFrame == nil else { return }
        if let h = h {
            let cur = w.contentRect(forFrameRect: w.frame).height
            guard CGFloat(h) > cur else { return }
            // 창 위쪽은 그대로 두고 아래로만 늘려요(창이 위로 움직이지 않게).
            // 화면 아래 공간이 모자라면 거기까지만 늘리고, 나머지는 설정 안에서 스크롤돼요.
            var f = w.frame
            var extra = CGFloat(h) - cur
            if let vf = (w.screen ?? NSScreen.main)?.visibleFrame { extra = max(0, min(extra, f.minY - vf.minY)) }
            guard extra > 0 else { return }
            if sheetFrame == nil { sheetFrame = w.frame; w.setFrameAutosaveName("") }   // 늘린 크기는 저장하지 않아요
            f.origin.y -= extra; f.size.height += extra
            w.setFrame(f, display: true, animate: true)
        } else if let sf = sheetFrame {
            sheetFrame = nil
            // 설정을 연 채로 창을 옮겼으면 옮긴 자리에서 높이만 되돌려요.
            let cur = w.frame
            w.setFrame(NSRect(x: cur.minX, y: cur.maxY - sf.height, width: cur.width, height: sf.height), display: true, animate: true)
            w.setFrameAutosaveName("TimerMain2")
        }
    }

    /// 창이 가려져 있어도 정확한 시각에 화면에 "끝났어요"를 알려요.
    private func scheduleAlarm(at ms: Double?, ticks: [Double]) {
        alarm?.invalidate(); alarm = nil
        tickTimers.forEach { $0.invalidate() }; tickTimers = []
        guard let ms = ms else { return }
        alarm = fire(at: ms, js: "window.__nativeAlarm && window.__nativeAlarm()")
        // 마지막 5초 소리도 창이 가려져 있을 때 늦지 않게 깨워요.
        tickTimers = ticks.map { fire(at: $0 + 20, js: "window.__nativeTick && window.__nativeTick()") }
    }

    private func fire(at ms: Double, js: String) -> Timer {
        let t = Timer(fire: Date(timeIntervalSince1970: ms / 1000), interval: 0, repeats: false) { [weak self] _ in
            self?.web?.evaluateJavaScript(js)
        }
        t.tolerance = 0.02
        RunLoop.main.add(t, forMode: .common)
        return t
    }

    /// 타이머가 도는 동안 macOS가 앱을 재우지 않게 해요.
    private func setBusy(_ on: Bool) {
        if on, activity == nil {
            activity = ProcessInfo.processInfo.beginActivity(options: [.userInitiatedAllowingIdleSystemSleep, .latencyCritical], reason: "타이머 진행 중")
        } else if !on, let a = activity {
            ProcessInfo.processInfo.endActivity(a); activity = nil
        }
    }

    private func play(_ name: String, loop: Bool, volume: Float) {
        sound?.stop()
        guard let s = NSSound(named: NSSound.Name(name))?.copy() as? NSSound else { return }
        s.loops = loop
        s.volume = volume
        s.play()
        sound = s
    }

    func stopAll() { sound?.stop(); setBusy(false) }
}

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate {
    var window: NSWindow!
    let bridge = Bridge()

    func applicationDidFinishLaunching(_ notification: Notification) {
        launchMs = Int(Date().timeIntervalSince(launchedAt) * 1000)
        // 이미 켜진 타이머가 있으면(예: 바탕화면 사본과 응용 프로그램 폴더 사본) 그쪽을 앞으로 부르고 끝나요.
        // 둘이 동시에 켜지면 단축키가 엇갈려요.
        if smokeMode == nil, Mover.moveIfNeeded() { return }
        if smokeMode == nil, let id = Bundle.main.bundleIdentifier {
            let others = NSRunningApplication.runningApplications(withBundleIdentifier: id).filter { $0 != .current && !$0.isTerminated }
            if let other = others.first {
                if #available(macOS 14.0, *) { other.activate() } else { other.activate(options: []) }
                NSApp.terminate(nil); return
            }
        }
        let config = WKWebViewConfiguration()
        if smokeMode != nil {
            // 점검은 사용자 설정과 섞이지 않게 따로 저장해요(같은 이름이면 다시 켜도 이어져서 '저장 유지'를 확인할 수 있어요).
            if #available(macOS 14.0, *), let name = smokeStore {
                var h = UInt64(14695981039346656037)
                for b in name.utf8 { h = (h ^ UInt64(b)) &* 1099511628211 }
                let s = String(format: "%016llx%016llx", h, h ^ 0x9e3779b97f4a7c15)
                let uuid = UUID(uuidString: "\(s.prefix(8))-\(s.dropFirst(8).prefix(4))-4\(s.dropFirst(13).prefix(3))-8\(s.dropFirst(17).prefix(3))-\(s.dropFirst(20).prefix(12))")!
                config.websiteDataStore = WKWebsiteDataStore(forIdentifier: uuid)
            } else {
                config.websiteDataStore = .nonPersistent()
            }
        }
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.add(bridge, name: "tm")
        config.userContentController.addUserScript(WKUserScript(source: "window.__NATIVE__ = true; window.__VERSION__ = \"\(Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "")\";", injectionTime: .atDocumentStart, forMainFrameOnly: true))

        let web = ClickWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.setValue(false, forKey: "drawsBackground")
        web.autoresizingMask = [.width, .height]
        if let url = Bundle.main.url(forResource: "index", withExtension: "html") {
            web.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
        }

        window = MainPanel(contentRect: NSRect(x: 0, y: 0, width: 480, height: 352),
                           styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                           backing: .buffered, defer: false)
        window.title = "타이머"
        window.isReleasedWhenClosed = false
        window.titlebarAppearsTransparent = true
        window.titleVisibility = .hidden
        window.isMovableByWindowBackground = true
        window.isOpaque = false
        window.backgroundColor = .clear
        window.contentMinSize = NSSize(width: 360, height: 300)

        let root = NSVisualEffectView(frame: window.contentRect(forFrameRect: window.frame))
        root.material = .hudWindow
        root.blendingMode = .behindWindow
        root.state = .active
        root.appearance = NSAppearance(named: .vibrantDark)
        web.frame = root.bounds
        root.addSubview(web)
        let strip = DragStrip(frame: NSRect(x: 0, y: root.bounds.height - 26, width: root.bounds.width - 130, height: 26))
        strip.autoresizingMask = [.width, .minYMargin]
        strip.web = web
        root.addSubview(strip)
        window.contentView = root

        window.center()
        if smokeMode == nil { window.setFrameAutosaveName("TimerMain2") }
        // 작게 보기 상태에서 강제 종료됐으면 작은 크기가 저장돼 있어요. 켤 때는 항상 보통 크기로.
        let f = window.frame
        if f.width < 360 || f.height < 300 {
            window.setFrame(NSRect(x: f.minX, y: f.maxY - 352, width: 480, height: 352), display: false)
        }
        lastOtherApp = NSWorkspace.shared.runningApplications.first { $0.ownsMenuBar && $0 != .current }
        bridge.web = web
        bridge.window = window
        if smokeMode == nil { registerHotKeys() }
        else { DispatchQueue.main.asyncAfter(deadline: .now() + 20) { print("{\"ok\":false,\"error\":\"timeout\"}"); exit(2) } }
        (window as? MainPanel)?.onUnwantedKey = { [weak self] in
            guard let self = self, !self.bridge.wantsKey, let prev = self.lastOtherApp, !prev.isTerminated else { return }
            activateAfterMouseUp(prev)
        }
        NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(otherAppActivated(_:)),
                                                          name: NSWorkspace.didActivateApplicationNotification, object: nil)
        // 빈 창이 먼저 번쩍 보이지 않게, 화면 내용이 준비되면 창을 띄워요(늦어도 1.5초 뒤에는 띄워요).
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self] in self?.showFirstTime() }
    }

    private var shownOnce = false
    func showFirstTime() {
        guard !shownOnce else { return }
        shownOnce = true
        window.makeKeyAndOrderFront(nil)
        if smokeMode == nil { NSApp.activate(ignoringOtherApps: true) }
    }

    /// 화면이 다 뜨면: 단축키 상태를 알려 주고, 점검 모드면 점검을 돌려요.
    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) { commitMs = Int(Date().timeIntervalSince(launchedAt) * 1000) }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        showFirstTime()
        let failed = hotkeyFailed.map(String.init).joined(separator: ",")
        webView.evaluateJavaScript("window.__hotkeyStatus && window.__hotkeyStatus({failed:[\(failed)]})")
        guard let mode = smokeMode else { return }
        webView.evaluateJavaScript("window.__smoke('\(mode)')") { result, error in
            let ms = Int(Date().timeIntervalSince(launchedAt) * 1000)
            guard let json = result as? String else { print("{\"ok\":false,\"error\":\"\(error.map { "\($0)" } ?? "no result")\"}"); exit(1) }
            print(json.dropLast() + ",\"launchMs\":\(launchMs),\"commitMs\":\(commitMs),\"readyMs\":\(ms),\"path\":\"\(Bundle.main.bundlePath)\"}")
            fflush(stdout)
            exit(json.contains("\"ok\":true") ? 0 : 1)
        }
    }

    /// 시스템 단축키(com.apple.symbolichotkeys) 중 켜져 있고 ⌃⌥만 쓰는 조합의 키 코드들.
    private func systemTakenKeys() -> Set<Int> {
        let ctrlOpt = 0x40000 | 0x80000, mask = 0x20000 | 0x40000 | 0x80000 | 0x100000
        guard let all = UserDefaults(suiteName: "com.apple.symbolichotkeys")?.dictionary(forKey: "AppleSymbolicHotKeys") else { return [] }
        var out = Set<Int>()
        for case let item as [String: Any] in all.values {
            guard (item["enabled"] as? Bool) ?? (item["enabled"] as? Int == 1),
                  let value = item["value"] as? [String: Any], let p = value["parameters"] as? [Int], p.count >= 3,
                  p[2] & mask == ctrlOpt else { continue }
            out.insert(p[1])
        }
        return out
    }

    /// 어느 앱을 쓰고 있든(발표 중에도) 듣는 단축키. 누른 키는 타이머만 받아서 슬라이드가 넘어가지 않아요.
    private func registerHotKeys() {
        // 누를 때와 뗄 때를 모두 받아요: ⌃⌥↑/↓를 꾹 누르면 계속 더하고 빼다가, 떼면 멈춰요.
        var specs = [EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed)),
                     EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyReleased))]
        InstallEventHandler(GetEventDispatcherTarget(), { _, event, ctx in
            var id = EventHotKeyID()
            GetEventParameter(event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID), nil,
                              MemoryLayout<EventHotKeyID>.size, nil, &id)
            let me = Unmanaged<AppDelegate>.fromOpaque(ctx!).takeUnretainedValue()
            let js = GetEventKind(event) == UInt32(kEventHotKeyReleased)
                ? "window.__hotKeyUp && window.__hotKeyUp(\(id.id))"
                : "window.__hotKey && window.__hotKey(\(id.id))"
            me.bridge.web?.evaluateJavaScript(js, completionHandler: nil)
            return noErr
        }, 2, &specs, Unmanaged.passUnretained(self).toOpaque(), nil)
        hotkeyFailed = []
        let taken = systemTakenKeys()
        for (id, k) in hotkeyTable {
            // 이 맥의 시스템 설정 > 키보드 단축키에 이미 등록된 조합이면 건드리지 않아요.
            if taken.contains(k) { hotkeyFailed.append(id); NSLog("시스템 단축키와 겹쳐서 건너뜀 %d", id); continue }
            var ref: EventHotKeyRef?
            let st = RegisterEventHotKey(UInt32(k), UInt32(controlKey | optionKey), EventHotKeyID(signature: 0x544D4552, id: id),
                                         GetEventDispatcherTarget(), 0, &ref)
            // 다른 앱이 이미 쓰는 조합이면 실패해요. 도움말에 '다른 앱이 사용 중'으로 보여 줘요.
            if st != noErr { hotkeyFailed.append(id); NSLog("단축키 등록 실패 %d (%d)", id, st) }
        }
        for (id, k, extra) in hotkeyExtra where !taken.contains(k) {
            var ref: EventHotKeyRef?
            _ = RegisterEventHotKey(UInt32(k), UInt32(controlKey | optionKey | extra), EventHotKeyID(signature: 0x544D4552, id: id),
                                    GetEventDispatcherTarget(), 0, &ref)
        }
    }

    /// 화면의 파일 고르기(내 소리 추가)에 맥 파일 선택 창을 띄워요.
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.allowedFileTypes = ["mp3", "wav", "m4a", "aac", "aif", "aiff", "caf"]
        panel.message = "타이머에 넣을 소리 파일을 골라 주세요"
        panel.prompt = "추가"
        // 타이머 창이 좁아서 창에 붙이지 않고 따로 띄워요.
        NSApp.activate(ignoringOtherApps: true)
        panel.begin { r in completionHandler(r == .OK ? panel.urls : nil) }
    }

    /// 화면의 확인 질문(예: 내 소리 지우기)을 맥 알림 창으로 보여 줘요.
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = NSAlert()
        a.messageText = message
        a.addButton(withTitle: "지우기")
        a.addButton(withTitle: "취소")
        a.beginSheetModal(for: window) { r in completionHandler(r == .alertFirstButtonReturn) }
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = NSAlert(); a.messageText = message
        a.beginSheetModal(for: window) { _ in completionHandler() }
    }

    /// 화면을 그리는 프로세스가 죽으면 빈 창이 되니 다시 불러와요.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        bridge.resetForReload()
        if let url = Bundle.main.url(forResource: "index", withExtension: "html") {
            webView.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
        }
    }

    func applicationDidBecomeActive(_ notification: Notification) {
        if NSApp.dockTile.badgeLabel == "!" { NSApp.dockTile.badgeLabel = nil }
        // 타이머 창을 마우스로 눌러서 앞으로 나온 거라면, 키보드를 원래 앱(PPT 등)에 바로 돌려줘요.
        let clickedHere = NSEvent.pressedMouseButtons & 1 != 0 && window.isVisible && window.frame.contains(NSEvent.mouseLocation)
        if clickedHere, !bridge.wantsKey, let prev = lastOtherApp, !prev.isTerminated {
            (window as? MainPanel)?.allowKey = false
            activateAfterMouseUp(prev)
            return
        }
        // 직접 앞으로 불렀을 때(⌘Tab·Dock·처음 켤 때)는 단축키를 쓸 수 있게 키보드를 받아요.
        (window as? MainPanel)?.allowKey = true
        if window.isVisible { bringToFront() }
    }
    /// Dock·⌘Tab·메뉴로 부르면 창을 확실히 맨 앞에. (패널은 앱이 앞으로 와도 창 순서가 안 바뀔 때가 있어서
    /// 한 번 떴다가 원래 앞에 있던 창 뒤로 내려가곤 했어요. 바로 한 번, 순서가 정리된 뒤 한 번 더 올려요.)
    func bringToFront() {
        // 앱이 앞에 있는 동안은 보통 창보다 한 층 위에 둬서, 창 순서가 정리될 때 아래로 깜빡 내려가지 않게 해요.
        // (다른 앱으로 넘어가면 applicationDidResignActive에서 원래 층으로 돌려요)
        if !bridge.onTop { window.level = .floating }
        window.makeKeyAndOrderFront(nil)
        window.orderFrontRegardless()
    }
    /// 마지막으로 앞에 있던 다른 앱(키보드를 돌려줄 곳)
    var lastOtherApp: NSRunningApplication?
    @objc func otherAppActivated(_ n: Notification) {
        guard let app = n.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication else { return }
        guard app.processIdentifier != ProcessInfo.processInfo.processIdentifier else { return }
        lastOtherApp = app
    }
    func applicationDidResignActive(_ notification: Notification) {
        // 다른 앱으로 넘어가면 다시 키보드를 안 가져가는 상태로.
        if !timerWantsKey { (window as? MainPanel)?.allowKey = false }
        bridge.applyTopLevel()
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        (window as? MainPanel)?.allowKey = true
        bringToFront()      // Dock 아이콘을 누르면 언제나 맨 앞으로
        return true
    }
    @objc func menuAction(_ sender: NSMenuItem) {
        guard let a = sender.representedObject as? String else { return }
        if !window.isVisible { bringToFront() }
        bridge.web?.evaluateJavaScript("window.__menu && window.__menu('\(a)')")
    }
    @objc func openGuide(_ sender: Any?) {
        NSWorkspace.shared.open(URL(string: "https://github.com/kimkh0118/timer#-사용-설명서")!)
    }
    @objc func showMainWindow(_ sender: Any?) {
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }
    func applicationWillTerminate(_ notification: Notification) {
        NSApp.dockTile.badgeLabel = nil
        if let nf = bridge.restoreFrame { window.setFrame(nf, display: false) }
        bridge.stopAll()
    }
}

func buildMenu() -> NSMenu {
    let main = NSMenu()
    let appItem = NSMenuItem(); main.addItem(appItem)
    let appMenu = NSMenu()
    appMenu.addItem(withTitle: "타이머에 관하여", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
    appMenu.addItem(.separator())
    appMenu.addItem(withTitle: "설정…", action: #selector(AppDelegate.menuAction(_:)), keyEquivalent: ",").representedObject = "settings"
    appMenu.addItem(.separator())
    appMenu.addItem(withTitle: "타이머 숨기기", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
    appMenu.addItem(.separator())
    appMenu.addItem(withTitle: "타이머 종료", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    appItem.submenu = appMenu

    let editItem = NSMenuItem(); main.addItem(editItem)
    let edit = NSMenu(title: "편집")
    edit.addItem(withTitle: "실행 취소", action: Selector(("undo:")), keyEquivalent: "z")
    edit.addItem(withTitle: "실행 복귀", action: Selector(("redo:")), keyEquivalent: "Z")
    edit.addItem(.separator())
    edit.addItem(withTitle: "오려두기", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
    edit.addItem(withTitle: "복사하기", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
    edit.addItem(withTitle: "붙여넣기", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
    edit.addItem(withTitle: "전체 선택", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
    editItem.submenu = edit

    // 키보드로도 메뉴 막대에서 모든 핵심 동작을 할 수 있게(⌃F2로 메뉴 막대 이동)
    let ctlItem = NSMenuItem(); main.addItem(ctlItem)
    let ctl = NSMenu(title: "타이머")
    for (title, action) in [("시작 / 일시정지", "toggle"), ("초기화", "reset"), ("1분(단위) 더하기", "plus"), ("1분(단위) 빼기", "minus")] {
        ctl.addItem(withTitle: title, action: #selector(AppDelegate.menuAction(_:)), keyEquivalent: "").representedObject = action
    }
    ctl.addItem(.separator())
    for (title, action) in [("작게 보기 켜기/끄기", "compact"), ("항상 위에 고정 켜기/끄기", "pin")] {
        ctl.addItem(withTitle: title, action: #selector(AppDelegate.menuAction(_:)), keyEquivalent: "").representedObject = action
    }
    ctlItem.submenu = ctl

    let winItem = NSMenuItem(); main.addItem(winItem)
    let win = NSMenu(title: "윈도우")
    win.addItem(withTitle: "최소화", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
    win.addItem(withTitle: "닫기", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
    win.addItem(.separator())
    win.addItem(withTitle: "타이머 창 보기", action: #selector(AppDelegate.showMainWindow(_:)), keyEquivalent: "0")
    winItem.submenu = win

    let helpItem = NSMenuItem(); main.addItem(helpItem)
    let help = NSMenu(title: "도움말")
    help.addItem(withTitle: "단축키 도움말", action: #selector(AppDelegate.menuAction(_:)), keyEquivalent: "/").representedObject = "help"
    help.addItem(withTitle: "사용 설명서 (웹)", action: #selector(AppDelegate.openGuide(_:)), keyEquivalent: "")
    helpItem.submenu = help
    NSApp.helpMenu = help
    return main
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.mainMenu = buildMenu()
app.run()
