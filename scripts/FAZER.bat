@echo off
chcp 65001 >nul
title FAZER - mascara CDP
color 0A
cls
echo.
echo  ========================================
echo   SO ESTE ARQUIVO - mascara CDP
echo  ========================================
echo.
echo  Seu Chromium:
echo  C:\src\chromium\src
echo.

if not exist "C:\src\chromium\src\v8\src\inspector\v8-runtime-agent-impl.cc" (
  color 0C
  echo  ERRO: nao achei o Chromium nesse caminho.
  echo  Abra o Explorer e confirme a pasta v8.
  pause
  exit /b 1
)

mkdir "%USERPROFILE%\Desktop\COMPILATION" 2>nul
cd /d "%USERPROFILE%\Desktop\COMPILATION"

echo  [1/3] Baixando patch...
powershell -NoProfile -ExecutionPolicy Bypass -Command "Invoke-WebRequest -UseBasicParsing 'https://raw.githubusercontent.com/9rw4w59zk2-boop/meu-navegador-studio/cursor/patch-cdp-runtime-enable-0e73/scripts/aplicar-patch-cdp-runtime.py' -OutFile 'aplicar-patch-cdp-runtime.py'"
if not exist aplicar-patch-cdp-runtime.py (
  color 0C
  echo  ERRO: sem internet / download falhou.
  pause
  exit /b 1
)

echo  [2/3] Aplicando patch no Chromium...
py aplicar-patch-cdp-runtime.py C:\src\chromium\src
if errorlevel 1 python aplicar-patch-cdp-runtime.py C:\src\chromium\src
if errorlevel 1 (
  color 0C
  echo  ERRO no patch.
  pause
  exit /b 1
)
echo  Patch OK.
echo.

set "OUT="
if exist "C:\src\chromium\src\out\Privacy160\build.ninja" set "OUT=C:\src\chromium\src\out\Privacy160"
if not defined OUT if exist "C:\src\chromium\src\out\Default\build.ninja" set "OUT=C:\src\chromium\src\out\Default"
if not defined OUT if exist "C:\src\chromium\src\out\Release\build.ninja" set "OUT=C:\src\chromium\src\out\Release"

if not defined OUT (
  echo  Nao achei a pasta out sozinho.
  echo  No Explorer abra: C:\src\chromium\src\out
  echo  Entre na pasta do build e copie o caminho da barra.
  echo.
  set /p OUT=Cole o caminho OUT aqui: 
)

if not exist "%OUT%\build.ninja" (
  color 0E
  echo.
  echo  Patch JA foi aplicado.
  echo  OUT invalido. Depois compile com:
  echo    autoninja -C CAMINHO_DO_OUT v8
  pause
  exit /b 0
)

set "NINJA="
where autoninja >nul 2>&1 && set "NINJA=autoninja"
if not defined NINJA where ninja >nul 2>&1 && set "NINJA=ninja"
if not defined NINJA if exist "C:\src\chromium\src\third_party\ninja\ninja.exe" set "NINJA=C:\src\chromium\src\third_party\ninja\ninja.exe"

if not defined NINJA (
  color 0E
  echo  Patch OK, mas ninja nao esta no PATH.
  echo  Abra o terminal do depot_tools e rode:
  echo    autoninja -C "%OUT%" v8
  pause
  exit /b 0
)

echo  [3/3] Compilando (pode demorar). Espere...
echo  OUT=%OUT%
%NINJA% -C "%OUT%" v8
if errorlevel 1 %NINJA% -C "%OUT%" chrome
if errorlevel 1 (
  color 0C
  echo  Compilacao falhou. Patch ja esta no source.
  pause
  exit /b 1
)

color 0A
echo.
echo  ========================================
echo   PRONTO
echo  ========================================
echo.
if exist "%OUT%\v8.dll" echo  Arquivo: %OUT%\v8.dll
if exist "%OUT%\chrome.dll" echo  Arquivo: %OUT%\chrome.dll
echo.
echo  Agora:
echo  1. Feche o Meu Navegador Studio
echo  2. Copie o v8.dll ou chrome.dll acima para
echo     a pasta do motor privacy160 (onde esta chrome.exe)
echo  3. Abra perfil Avancado e teste hasCDP
echo.
pause
