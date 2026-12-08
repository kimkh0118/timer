# 타이머 윈도우 자동 설치: PowerShell에 한 줄 붙여 넣으면 받기 → 설치 → 실행까지 해요.
#   irm https://timer-apps.kimkh0118.workers.dev/install.ps1 | iex
# 이미 설치돼 있으면 최신 버전으로 바꿔요(설정은 그대로 남아요). 관리자 권한은 필요 없어요.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # 진행 막대를 끄면 다운로드가 훨씬 빨라요
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

# 사이트를 거쳐 받아요(실제 설치 수를 세요). 사이트가 안 되면 GitHub에서 바로 받아요.
$url = 'https://timer-apps.kimkh0118.workers.dev/download/timer/latest/win-setup?src=install'
$fallback = 'https://github.com/kimkh0118/timer/releases/latest/download/Timer-Setup.exe'
$tmp = Join-Path $env:TEMP ("timer-setup-" + [guid]::NewGuid().ToString('N') + '.exe')

function Say($t) { Write-Host $t -ForegroundColor Cyan }

try {
  Say '⬇  타이머 최신 버전을 받는 중…'
  try { Invoke-WebRequest -Uri $url -OutFile $tmp -UseBasicParsing } catch { Invoke-WebRequest -Uri $fallback -OutFile $tmp -UseBasicParsing }

  $running = Get-Process -Name 'Timer' -ErrorAction SilentlyContinue
  if ($running) {
    Say '⏹  켜져 있는 타이머를 끄는 중…'
    $running | Stop-Process -Force
    Start-Sleep -Milliseconds 800
  }

  Say '📦 설치하는 중…'
  $p = Start-Process -FilePath $tmp -ArgumentList '/S' -Wait -PassThru
  if ($p.ExitCode -ne 0) { throw "설치 프로그램이 오류 코드 $($p.ExitCode)로 끝났어요." }

  # 내 계정 전용으로 설치돼요: %LOCALAPPDATA%\Programs\Timer\Timer.exe
  $exe = Join-Path $env:LOCALAPPDATA 'Programs\Timer\Timer.exe'
  if (-not (Test-Path $exe)) {
    $found = Get-ChildItem (Join-Path $env:LOCALAPPDATA 'Programs') -Filter 'Timer.exe' -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($found) { $exe = $found.FullName }
  }
  if (-not (Test-Path $exe)) { throw '설치는 끝났는데 앱 위치를 찾지 못했어요. 시작 메뉴에서 "타이머"를 열어 주세요.' }

  Say '✅ 설치 완료! 타이머를 여는 중…'
  Start-Process -FilePath $exe
}
catch {
  Write-Host ("설치하지 못했어요: " + $_.Exception.Message) -ForegroundColor Red
}
finally {
  Remove-Item $tmp -Force -ErrorAction SilentlyContinue
}
