import Carbon.HIToolbox
import Cocoa
import WebKit

// 타이머 — 작은 맥용 타이머 앱
// 화면은 index.html(웹)로 그리고, 창 고정·알람·소리 같은 맥 기능은 여기서 맡아요.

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
        window?.performDrag(with: e)
    }
}

/// 다른 앱에 키보드를 돌려줄 때, 마우스 버튼을 다 뗀 다음에 돌려줘요.
/// (누르는 중에 앱이 바뀌면 타이머 버튼 클릭이 완성되지 않아서 가끔 안 눌린 것처럼 돼요)
func activateAfterMouseUp(_ app: NSRunningApplication, waited: Int = 0) {
    if NSEvent.pressedMouseButtons & 1 != 0 && waited < 100 {      // 최대 약 3초까지 기다려요
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.03) { activateAfterMouseUp(app, waited: waited + 1) }
        return
    }
    // 마우스를 뗀 직후 클릭이 화면에 전달될 틈을 조금 줘요.
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) {
        guard !app.isTerminated else { return }
        if #available(macOS 14.0, *) { app.activate() } else { app.activate(options: []) }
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
    private var onTop = false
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
            wantsKey = true
            (window as? MainPanel)?.allowKey = true
            window?.makeKey()
        case "releaseKey":
            wantsKey = false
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
        let config = WKWebViewConfiguration()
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

        window = MainPanel(contentRect: NSRect(x: 0, y: 0, width: 400, height: 320),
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
        window.setFrameAutosaveName("TimerMain2")
        // 작게 보기 상태에서 강제 종료됐으면 작은 크기가 저장돼 있어요. 켤 때는 항상 보통 크기로.
        let f = window.frame
        if f.width < 360 || f.height < 300 {
            window.setFrame(NSRect(x: f.minX, y: f.maxY - 320, width: 400, height: 320), display: false)
        }
        lastOtherApp = NSWorkspace.shared.runningApplications.first { $0.ownsMenuBar && $0 != .current }
        bridge.web = web
        bridge.window = window
        registerHotKeys()
        (window as? MainPanel)?.onUnwantedKey = { [weak self] in
            guard let self = self, !self.bridge.wantsKey, let prev = self.lastOtherApp, !prev.isTerminated else { return }
            activateAfterMouseUp(prev)
        }
        NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(otherAppActivated(_:)),
                                                          name: NSWorkspace.didActivateApplicationNotification, object: nil)
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    /// 어느 앱을 쓰고 있든(발표 중에도) 듣는 단축키. 누른 키는 타이머만 받아서 슬라이드가 넘어가지 않아요.
    private func registerHotKeys() {
        var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetEventDispatcherTarget(), { _, event, ctx in
            var id = EventHotKeyID()
            GetEventParameter(event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID), nil,
                              MemoryLayout<EventHotKeyID>.size, nil, &id)
            let me = Unmanaged<AppDelegate>.fromOpaque(ctx!).takeUnretainedValue()
            me.bridge.web?.evaluateJavaScript("window.__hotKey && window.__hotKey(\(id.id))", completionHandler: nil)
            return noErr
        }, 1, &spec, Unmanaged.passUnretained(self).toOpaque(), nil)
        let keys = [kVK_ANSI_S, kVK_ANSI_R, kVK_ANSI_Equal, kVK_ANSI_Minus, kVK_ANSI_M]
        for (i, k) in keys.enumerated() {
            var ref: EventHotKeyRef?
            let st = RegisterEventHotKey(UInt32(k), UInt32(optionKey), EventHotKeyID(signature: 0x544D4552, id: UInt32(i + 1)),
                                         GetEventDispatcherTarget(), 0, &ref)
            if st != noErr { NSLog("단축키 등록 실패 %d (%d)", i + 1, st) }
        }
        watchSlides(NSWorkspace.shared.frontmostApplication)
    }

    /// 발표 앱이 앞에 있을 때만 슬라이드쇼인지 살펴봐요(평소엔 아무 일도 안 해요).
    private var slideWatch: Timer?
    private func watchSlides(_ app: NSRunningApplication?) {
        slideWatch?.invalidate(); slideWatch = nil
        if let id = app?.bundleIdentifier, isSlideApp(id) {
            let t = Timer(timeInterval: 0.7, repeats: true) { [weak self] _ in self?.updateSlideKeys() }
            t.tolerance = 0.2
            RunLoop.main.add(t, forMode: .common)
            slideWatch = t
        }
        updateSlideKeys()
    }

    /// 슬라이드쇼가 떠 있는 동안에만 S·R·M·+·− 한 키로도 조작해요. 늘 켜 두면 다른 앱에서 그 글자를 칠 수 없어서요.
    private var slideKeys: [EventHotKeyRef] = []
    private func updateSlideKeys() {
        let on = slideshowRunning()
        guard on == slideKeys.isEmpty else { return }
        if on {
            for (id, k) in [(1, kVK_ANSI_S), (2, kVK_ANSI_R), (5, kVK_ANSI_M), (3, kVK_ANSI_Equal), (4, kVK_ANSI_Minus), (3, kVK_ANSI_KeypadPlus), (4, kVK_ANSI_KeypadMinus)] {
                var ref: EventHotKeyRef?
                RegisterEventHotKey(UInt32(k), 0, EventHotKeyID(signature: 0x544D4552, id: UInt32(id)), GetEventDispatcherTarget(), 0, &ref)
                if let ref = ref { slideKeys.append(ref) }
            }
        } else {
            slideKeys.forEach { UnregisterEventHotKey($0) }
            slideKeys = []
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
        if window.isVisible { window.makeKey() }
    }
    /// 마지막으로 앞에 있던 다른 앱(키보드를 돌려줄 곳)
    var lastOtherApp: NSRunningApplication?
    @objc func otherAppActivated(_ n: Notification) {
        guard let app = n.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication else { return }
        watchSlides(app)
        guard app.processIdentifier != ProcessInfo.processInfo.processIdentifier else { return }
        lastOtherApp = app
    }
    func applicationDidResignActive(_ notification: Notification) {
        // 다른 앱으로 넘어가면 다시 키보드를 안 가져가는 상태로.
        (window as? MainPanel)?.allowKey = false
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag { window.makeKeyAndOrderFront(nil) }
        return true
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

    let winItem = NSMenuItem(); main.addItem(winItem)
    let win = NSMenu(title: "윈도우")
    win.addItem(withTitle: "최소화", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
    win.addItem(withTitle: "닫기", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
    win.addItem(.separator())
    win.addItem(withTitle: "타이머 창 보기", action: #selector(AppDelegate.showMainWindow(_:)), keyEquivalent: "0")
    winItem.submenu = win
    return main
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.mainMenu = buildMenu()
app.run()
