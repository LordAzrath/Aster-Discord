@echo off
setlocal
set "ASTER_ROOT=%~dp0"
if "%~1"=="" (start "" explorer.exe "%ASTER_ROOT%" & exit /b 0)
if not exist "%ASTER_ROOT%windows\aster.ps1" (echo Aster files not found. Extract the complete package.& exit /b 2)
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%ASTER_ROOT%windows\aster.ps1" %*
exit /b %ERRORLEVEL%
