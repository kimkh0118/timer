// 타이머 단축키 정의 — 앱 도움말, 앱 키 처리, 배포 사이트 사용법 페이지가 모두 이 파일 하나를 봐요.
// 여기만 고치면 세 곳이 함께 바뀌어요. (사이트는 Node에서 require로 읽어요)
//
// scope
//   window : 타이머 창이 키보드를 받고 있을 때 (맥: 타이머를 ⌘Tab·Dock으로 앞으로 불렀을 때 / 윈도우: 시간 입력 중)
//   global : 어디서나 — 다른 앱, 키노트·파워포인트 발표 중 모두 같은 키 (맥 ⌃⌥, 윈도우 Ctrl+Alt)
//            운영체제 기본 단축키와 겹치지 않는 조합만 써요. (맥 ⌥ 하나만 쓰면 특수문자 입력과 겹쳐요)
//   edit   : 시간 입력칸이 열려 있을 때
(function (root) {
  const SHORTCUTS = [
    { action: "toggle", label: "시작 / 일시정지 / 알람 끄기",
      keys: { window: ["Space", "S"], global: { mac: "⌃⌥S", win: "Ctrl+Alt+S" } } },
    { action: "reset", label: "처음으로 (초기화)",
      keys: { window: ["R"], global: { mac: "⌃⌥R", win: "Ctrl+Alt+R" } } },
    { action: "plus", label: "고른 단위만큼 더하기",
      keys: { window: ["↑", "+"], global: { mac: "⌃⌥↑", win: "Ctrl+Alt+=" } } },
    { action: "minus", label: "고른 단위만큼 빼기",
      keys: { window: ["↓", "−"], global: { mac: "⌃⌥↓", win: "Ctrl+Alt+-" } } },
    { action: "compact", label: "작게 보기 켜기 / 끄기",
      keys: { window: ["M"], global: { mac: "⌃⌥M", win: "Ctrl+Alt+M" } } },
    { action: "pin", label: "항상 위에 고정 켜기 / 끄기",
      keys: { window: ["P"], global: { mac: "⌃⌥P", win: "Ctrl+Alt+P" } } },
    { action: "unitBigger", label: "큰 단위로 바꾸기 (초 → 분 → 시)",
      keys: { window: ["←"], global: { mac: "⌃⌥←", win: "Ctrl+Alt+←" } } },
    { action: "unitSmaller", label: "작은 단위로 바꾸기 (시 → 분 → 초)",
      keys: { window: ["→"], global: { mac: "⌃⌥→", win: "Ctrl+Alt+→" } } },
  ];

  // 전역 단축키의 실제 키(맥: ⌃⌥ + 키, 윈도우: Electron accelerator) — 등록할 때 씀
  const GLOBAL_KEYS = {
    toggle: { mac: "S", win: "Control+Alt+S", id: 1 },
    reset: { mac: "R", win: "Control+Alt+R", id: 2 },
    plus: { mac: "Up", win: "Control+Alt+=", also: ["Control+Alt+Plus", "Control+Alt+numadd"], id: 3 },   // 맥은 ⌃⌥↑(⌃⌥= 도 돼요), 윈도우는 Shift·숫자 패드도
    minus: { mac: "Down", win: "Control+Alt+-", also: ["Control+Alt+numsub"], id: 4 },
    compact: { mac: "M", win: "Control+Alt+M", id: 5 },
    pin: { mac: "P", win: "Control+Alt+P", id: 6 },
    unit: { mac: "U", id: 7 },          // 시→분→초 차례로
    unitBigger: { mac: "Left", win: "Control+Alt+Left", id: 8 },                        // ⌃⌥← 큰 단위로 (초→분→시)
    unitSmaller: { mac: "Right", win: "Control+Alt+Right", id: 9 },                      // ⌃⌥→ 작은 단위로 (시→분→초)
  };

  // 운영체제가 쓰는 조합이라 앱이 쓰면 안 되는 키(테스트에서 겹치는지 확인해요)
  const RESERVED = {
    mac: ["⌥S", "⌥R", "⌥M", "⌥P", "⌥+", "⌥−", "⌃Space", "⌃⌥Space", "⌃↑", "⌃↓", "⌃←", "⌃→", "⌘Q", "⌘W", "⌘H", "⌘M", "⌘Tab", "⌘Space", "⌃Space", "⌥⌘Esc", "⌘C", "⌘V", "⌘X", "⌘Z", "⌘A"],
    win: ["Alt+F4", "Alt+Tab", "Ctrl+Alt+Del", "Ctrl+Alt+↑", "Ctrl+Alt+↓", "Ctrl+C", "Ctrl+V", "Ctrl+X", "Ctrl+Z", "Ctrl+A", "Win+L"],
  };

  const pick = (k, os) => (typeof k === "string" ? k : k[os]);
  // 표 한 줄씩: { label, window, global } (각 칸은 문자열, 없으면 "")
  function rows(os) {
    return SHORTCUTS.map(s => ({
      action: s.action,
      label: s.label,
      window: (s.keys.window || s.keys.edit || []).map(k => pick(k, os)).join(" · "),
      global: s.keys.global ? s.keys.global[os] : "",
      scope: s.keys.edit ? "edit" : "window",
    }));
  }

  // 도움말 표에 보여 줄 줄(앱 도움말과 사이트 설명서가 함께 써요).
  // 윈도우판 타이머 창은 발표 앱의 키보드를 뺏지 않으려고 키를 받지 않아서, 창 키는 시간 입력 중 키만 보여요.
  const HELP = {
    mac: { windowHeader: "타이머 창", note: "⌃⌥(control + option) 단축키는 다른 앱을 쓸 때도, 키노트·파워포인트 발표 중에도 똑같이 돼요. 슬라이드는 넘어가지 않아요." },
    win: { windowHeader: "시간 입력 중", note: "Ctrl+Alt 단축키는 다른 앱을 쓸 때도, 파워포인트 발표 중에도 똑같이 돼요. 슬라이드는 넘어가지 않아요." },
  };
  // 표에는 기능마다 키 하나만: 어디서나 되는 키가 있으면 그것, 없으면 대표 키 하나.
  const allKeys = r => r.global || r.window.split(" · ")[0];
  function helpRows(os) {
    return rows(os)
      .map(r => Object.assign({}, r, { window: os === "win" && r.scope !== "edit" ? "" : r.window }))
      .filter(r => r.window || r.global)
      .map(r => Object.assign(r, { keys: allKeys(r) }));
  }

  function keycaps(keys) {
    const windows = /^Ctrl\+Alt\+(.+)$/.exec(keys);
    return windows ? ["Ctrl", "Alt", windows[1]] : [keys];
  }

  const api = { keycaps, SHORTCUTS, GLOBAL_KEYS, RESERVED, HELP, rows, helpRows };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.TimerShortcuts = api;
})(typeof window !== "undefined" ? window : this);
