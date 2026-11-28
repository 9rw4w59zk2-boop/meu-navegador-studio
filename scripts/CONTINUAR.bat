@echo off
chcp 65001 >nul
title CONTINUAR compilacao CDP
color 0A
cls
echo.
echo  Corrige o patch e CONTINUA a compilacao (nao do zero).
echo.

cd /d C:\src\chromium\src
if errorlevel 1 (
  echo ERRO: pasta Chromium nao encontrada
  pause
  exit /b 1
)

mkdir "%USERPROFILE%\Desktop\COMPILATION" 2>nul
cd /d "%USERPROFILE%\Desktop\COMPILATION"

echo [1/2] Baixando corretor do patch...
powershell -NoProfile -ExecutionPolicy Bypass -Command "Invoke-WebRequest -UseBasicParsing ('https://raw.githubusercontent.com/9rw4w59zk2-boop/meu-navegador-studio/cursor/patch-cdp-runtime-enable-0e73/scripts/aplicar-patch-cdp-runtime.py?t='+[DateTime]::UtcNow.Ticks) -OutFile 'aplicar-patch-cdp-runtime.py'"

echo [2/2] Corrigindo source e compilando...
py aplicar-patch-cdp-runtime.py C:\src\chromium\src
if errorlevel 1 python aplicar-patch-cdp-runtime.py C:\src\chromium\src
if errorlevel 1 (
  color 0C
  echo ERRO no corretor
  pause
  exit /b 1
)

cd /d C:\src\chromium\src
set DEPOT_TOOLS_WIN_TOOLCHAIN=0
third_party\ninja\ninja.exe -C out\Privacy160 v8
if errorlevel 1 (
  color 0C
  echo Compilacao falhou de novo. Manda print.
  pause
  exit /b 1
)

color 0A
echo.
echo PRONTO - compilacao incremental terminou.
if exist "out\Privacy160\v8.dll" echo ACHEI: out\Privacy160\v8.dll
if exist "out\Privacy160\chrome.dll" echo ACHEI: out\Privacy160\chrome.dll
echo.
pause
