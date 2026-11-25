@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
pushd "%~dp0" >nul 2>&1
if errorlevel 1 goto :folder_error
for %%F in ("runtime\node.exe" "server\user-account\acceptance.ts" "dist\index.html" "docs\account\user-agreement-draft.md" "docs\account\privacy-policy-draft.md" "package.json") do (
    if not exist "%%~F" (
        echo 缺少文件 "%%~F"
        goto :incomplete
    )
)
echo 正在启动 JX TOOLS 本机验收。请保留此窗口。
".\runtime\node.exe" ".\server\user-account\acceptance.ts" ".\dist" ".\account-trial-data" ".\docs\account" --open-browser
set "jx_exit=%ERRORLEVEL%"
popd
if "%jx_exit%"=="0" exit /b 0
echo 启动已停止，请查看上方提示。
pause
exit /b %jx_exit%

:incomplete
echo 请关闭此窗口，右键下载的 ZIP，选择「全部解压」。打开解压后的文件夹，再双击「开始验收.cmd」。
popd
pause
exit /b 1

:folder_error
echo 无法进入启动文件夹。请将整个 ZIP 解压到本机可访问的文件夹，再运行「开始验收.cmd」。
pause
exit /b 1
