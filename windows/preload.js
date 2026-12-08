// 윈도우판 연결 다리: 화면(index.html)은 맥판과 똑같이 window.webkit.messageHandlers.tm.postMessage(...)로
// 말을 걸어요. 여기서 그 말을 받아 윈도우 쪽(main.js)에 그대로 전해 줘요.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("webkit", {
  messageHandlers: { tm: { postMessage: msg => ipcRenderer.send("tm", msg) } },
});
contextBridge.exposeInMainWorld("__NATIVE__", true);
contextBridge.exposeInMainWorld("__WINDOWS__", true);
contextBridge.exposeInMainWorld("__VERSION__", ipcRenderer.sendSync("version"));
contextBridge.exposeInMainWorld("__winCtl", {
  close: () => ipcRenderer.send("win", "close"),
  minimize: () => ipcRenderer.send("win", "minimize"),
});

// 윈도우 전용 손질: 창 끌기 영역, 창 버튼(최소화·닫기)
window.addEventListener("DOMContentLoaded", () => {
  const css = document.createElement("style");
  css.textContent = `
    /* 빈 곳을 잡고 끌면 창이 움직여요 (버튼·입력칸·시간 숫자는 그대로 눌려요) */
    body:not(.sheet-open) { -webkit-app-region: drag; }
    button, input, select, label, summary, a, .u, .sheet, .time.edit, #time, .winbtns { -webkit-app-region: no-drag; }
    /* 맥의 유리(반투명 어두운) 배경과 최대한 같은 색. 색을 고르면 그 색이 이 위에 덮여요. */
    html { background: linear-gradient(160deg, #3b3b3f 0%, #2a2a2d 55%, #232326 100%); }
    .hex { font-family: Consolas, ui-monospace, monospace; }
    /* 창 버튼: 윈도우 사용자도 바로 알 수 있게 ✕(닫기)·−(최소화)를 마우스를 올리면 보여 줘요(맥과 같아요) */
    .winbtns { position: fixed; top: 8px; left: 10px; z-index: 30; display: flex; gap: 7px; }
    .winbtns button { width: 16px; height: 16px; border-radius: 50%; border: 0; padding: 0; cursor: pointer;
      display: flex; align-items: center; justify-content: center; color: transparent; }
    .winbtns:hover button { color: rgba(0,0,0,.62); }
    .winbtns svg { width: 8px; height: 8px; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; fill: none; }
    .winbtns button:hover { filter: brightness(.92); color: rgba(0,0,0,.85) !important; }
    .winbtns .wclose { background: #ff5f57; } .winbtns .wmin { background: #febc2e; }
    body.compact .winbtns { display: none; }
  `;
  document.head.appendChild(css);

  const bar = document.createElement("div");
  bar.className = "winbtns";
  bar.innerHTML = '<button class="wclose" title="닫기" aria-label="닫기"><svg viewBox="0 0 8 8"><path d="M1 1l6 6M7 1l-6 6"/></svg></button><button class="wmin" title="최소화" aria-label="최소화"><svg viewBox="0 0 8 8"><path d="M1 4h6"/></svg></button>';
  bar.querySelector(".wclose").onclick = () => ipcRenderer.send("win", "close");
  bar.querySelector(".wmin").onclick = () => ipcRenderer.send("win", "minimize");
  document.body.appendChild(bar);

  // 설정이 열려 있을 때는 빈 곳 클릭으로 설정을 닫아야 하니 끌기를 잠깐 꺼요.
  const sheet = document.getElementById("sheet");
  if (sheet) new MutationObserver(() => document.body.classList.toggle("sheet-open", !sheet.hidden))
    .observe(sheet, { attributes: true, attributeFilter: ["hidden"] });
});
