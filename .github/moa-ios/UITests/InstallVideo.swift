// 아이폰 Safari에서 MOA 웹앱을 '홈 화면에 추가'하는 과정을 실제로 눌러 가며 진행해요(영상은 바깥에서 녹화).
import XCTest

final class InstallVideo: XCTestCase {
    let stepsPath = "/tmp/moa-steps.txt"
    func mark(_ t: String) {
        let line = "\(Date().timeIntervalSince1970)|\(t)\n"
        if let h = FileHandle(forWritingAtPath: stepsPath) { h.seekToEndOfFile(); h.write(line.data(using: .utf8)!); h.closeFile() }
        else { try? line.write(toFile: stepsPath, atomically: true, encoding: .utf8) }
    }
    func find(_ app: XCUIApplication, _ labels: [String], timeout: TimeInterval = 8) -> XCUIElement? {
        let end = Date().addingTimeInterval(timeout)
        repeat {
            for l in labels {
                let q = app.descendants(matching: .any).matching(NSPredicate(format: "identifier == %@ OR label == %@", l, l))
                let e = q.firstMatch
                if e.exists { return e }
            }
            Thread.sleep(forTimeInterval: 0.5)
        } while Date() < end
        print("못 찾음 \(labels)")
        return nil
    }
    func tap(_ app: XCUIApplication, _ labels: [String], scroll: XCUIElement? = nil) -> Bool {
        var e = find(app, labels)
        var n = 0
        while (e == nil || !(e!.isHittable)) && scroll != nil && n < 4 { scroll!.swipeUp(); n += 1; e = find(app, labels, timeout: 2) }
        guard let el = e else { return false }
        el.tap(); return true
    }
    func testInstall() throws {
        try? FileManager.default.removeItem(atPath: stepsPath)
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        let home = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        XCUIDevice.shared.press(.home); sleep(2)
        mark("START")
        mark("1. 아이폰 Safari로 mostopionaplus.web.app 을 열어요")
        safari.open(URL(string: ProcessInfo.processInfo.environment["WEBAPP"] ?? "https://mostopionaplus.web.app")!)
        sleep(10)
        mark("2. 아래쪽 공유 버튼(네모에 위 화살표)을 눌러요")
        sleep(2)
        if !tap(safari, ["ShareButton", "공유", "Share"]) {
            _ = tap(safari, ["MoreButton", "더 보기", "More"]); sleep(2); _ = tap(safari, ["공유", "Share"])
        }
        sleep(3)
        mark("3. 목록에서 '홈 화면에 추가'를 눌러요")
        sleep(2)
        let sheet = safari.otherElements["ActivityListView"].exists ? safari.otherElements["ActivityListView"] : safari.collectionViews.firstMatch
        _ = tap(safari, ["홈 화면에 추가", "Add to Home Screen"], scroll: sheet)
        sleep(3)
        mark("4. 오른쪽 위 '추가'를 누르면 끝! 설치·권한 허용 없어요")
        sleep(2)
        _ = tap(safari, ["추가", "Add"])
        sleep(4)
        mark("5. 홈 화면의 MOA 아이콘을 누르면 앱처럼 열려요")
        XCUIDevice.shared.press(.home); sleep(3)
        if let icon = find(home, ["MOA"], timeout: 6) { icon.tap() }
        sleep(10)
        mark("END")
    }
}
