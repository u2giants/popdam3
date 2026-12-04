@echo off
REM PopDAM Protocol Handler Installer for Windows
REM Registers the popdam:// URI scheme so "Open Folder" works from the web app.
REM
REM Usage: Double-click to run (or right-click → Run as Administrator)
REM Uses REG ADD to register the current user.

echo.
echo === PopDAM Protocol Handler Installer ===
echo.

REM 1. Ensure C:\PopDAM exists
if not exist "C:\PopDAM" (
    mkdir "C:\PopDAM"
    echo [OK] Created C:\PopDAM\
) else (
    echo [OK] C:\PopDAM\ already exists
)

REM 2. Check that popdam-open.js is in place
if not exist "C:\PopDAM\popdam-open.js" (
    echo.
    echo [!] C:\PopDAM\popdam-open.js is missing, so popdam:// was not registered; run Step 1 on the PopDAM Downloads page first.
    pause
    exit /b 1
)

REM 3. Register the popdam:// protocol handler
reg add "HKCU\Software\Classes\popdam" /ve /d "URL:PopDAM Protocol" /f >nul 2>&1
reg add "HKCU\Software\Classes\popdam" /v "URL Protocol" /d "" /f >nul 2>&1
reg add "HKCU\Software\Classes\popdam\shell\open\command" /ve /d "\"%SystemRoot%\System32\wscript.exe\" //E:JScript \"C:\PopDAM\popdam-open.js\" \"%%1\"" /f >nul 2>&1

if %errorlevel% equ 0 (
    echo [OK] Protocol handler registered: popdam://
) else (
    echo [ERROR] Failed to register protocol handler.
    echo         Try right-clicking this file and selecting "Run as Administrator".
)

echo.
echo Installation complete! Restart your browser for changes to take effect.
echo.
pause
