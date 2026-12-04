// 빌드 뒤 정리: x64 설치 파일을 예전 이름(Timer-Setup.exe)으로 바꿔요.
// 이미 설치된 예전 버전의 업데이트 버튼이 이 이름을 받으러 가기 때문이에요. ARM PC용은 Timer-Setup-arm64.exe.
const fs = require("fs"), path = require("path");
const dist = path.join(__dirname, "dist");
for (const f of ["Timer-Setup.exe", "Timer-Setup.exe.blockmap"]) fs.rmSync(path.join(dist, f), { force: true });
fs.renameSync(path.join(dist, "Timer-Setup-x64.exe"), path.join(dist, "Timer-Setup.exe"));
for (const f of fs.readdirSync(dist).filter(f => /\.(exe|zip)$/.test(f)))
  console.log(f.padEnd(30), (fs.statSync(path.join(dist, f)).size / 1048576).toFixed(1) + " MB");
