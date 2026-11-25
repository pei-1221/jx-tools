@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo JX TOOLS 本机验收。关闭本窗口可停止服务。
start "" /b powershell -NoProfile -Command "for ($i=0; $i -lt 30; $i++) { try { $r=Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 http://127.0.0.1:5186/api/account/session; if ($r.StatusCode -eq 200) { Start-Process 'http://127.0.0.1:5186/#/cleaning'; break } } catch {} Start-Sleep -Milliseconds 400 }"
"runtime\node.exe" "server\user-account\acceptance.ts" "dist" "account-trial-data" "docs\account"
pause
