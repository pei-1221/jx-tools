@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0.."
where node >nul 2>nul
if errorlevel 1 (
  echo 未找到 Node.js。请先安装 Node.js 24，再重新打开本文件。
  echo 官方下载网址：https://nodejs.org/
  pause
  exit /b 1
)
node -e "if(Number(process.versions.node.split('.')[0])!==24)process.exit(1)"
if errorlevel 1 (
  echo 本测试包需要 Node.js 24。当前版本：
  node --version
  pause
  exit /b 1
)
node local-test/start.ts
if errorlevel 1 pause
