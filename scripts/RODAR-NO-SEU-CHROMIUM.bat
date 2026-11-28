@echo off
chcp 65001 >nul
title Patch CDP no seu Chromium (C:\src\chromium\src)
:: Caminho fixo do seu PC - sem PowerShell fancy
set "SRC=C:\src\chromium\src"
set "PACK=%USERPROFILE%\Desktop\COMPILATION"
mkdir "%PACK%" 2>nul
cd /d "%PACK%"

echo.
echo SRC fixo: %SRC%
if not exist "%SRC%\v8\src\inspector\v8-runtime-agent-impl.cc" (
  echo [ERRO] Nao achei o Chromium em %SRC%
  pause
  exit /b 1
)

echo Baixando arquivos...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$b='https://raw.githubusercontent.com/9rw4w59zk2-boop/meu-navegador-studio/cursor/patch-cdp-runtime-enable-0e73'; $t=[DateTime]::UtcNow.Ticks; Invoke-WebRequest -UseBasicParsing ($b+'/scripts/aplicar-patch-cdp-runtime.py?t='+$t) -OutFile 'aplicar-patch-cdp-runtime.py'; Invoke-WebRequest -UseBasicParsing ($b+'/scripts/MASCARA-CDP-1-CLICK.ps1?t='+$t) -OutFile 'MASCARA-CDP-1-CLICK.ps1'"

if not exist "aplicar-patch-cdp-runtime.py" (
  echo [ERRO] Download falhou
  pause
  exit /b 1
)

echo.
echo [1/2] Aplicando patch...
py aplicar-patch-cdp-runtime.py "%SRC%"
if errorlevel 1 (
  python aplicar-patch-cdp-runtime.py "%SRC%"
)
if errorlevel 1 (
  echo [ERRO] Patch falhou
  pause
  exit /b 1
)
echo Patch OK.

set "OUT="
if exist "%SRC%\out\Privacy160\build.ninja" set "OUT=%SRC%\out\Privacy160"
if not defined OUT if exist "%SRC%\out\Default\build.ninja" set "OUT=%SRC%\out\Default"
if not defined OUT if exist "%SRC%\out\Release\build.ninja" set "OUT=%SRC%\out\Release"

if not defined OUT (
  echo.
  echo Nao achei out\Privacy160 automaticamente.
  echo Digite o caminho completo da pasta OUT (tem build.ninja dentro):
  set /p OUT=OUT^> 
)

if not exist "%OUT%\build.ninja" (
  echo [ERRO] OUT invalido: %OUT%
  echo Patch JA foi aplicado. Voce pode compilar depois com autoninja.
  pause
  exit /b 1
)

set "NINJA="
where autoninja >nul 2>&1 && set "NINJA=autoninja"
if not defined NINJA where ninja >nul 2>&1 && set "NINJA=ninja"
if not defined NINJA if exist "%SRC%\third_party\ninja\ninja.exe" set "NINJA=%SRC%\third_party\ninja\ninja.exe"

if not defined NINJA (
  echo [AVISO] ninja nao encontrado. Patch OK; compile depois:
  echo   autoninja -C "%OUT%" v8
  pause
  exit /b 0
)

echo.
echo [2/2] Compilando v8 em %OUT% ...
%NINJA% -C "%OUT%" v8
if errorlevel 1 (
  echo Tentando chrome...
  %NINJA% -C "%OUT%" chrome
)
if errorlevel 1 (
  echo [ERRO] Compilacao falhou. Patch ja esta no source.
  pause
  exit /b 1
)

echo.
echo PRONTO. Se gerou v8.dll ou chrome.dll em:
echo   %OUT%
echo Feche o Studio e copie por cima de:
echo   %%LOCALAPPDATA%%\Meu Navegador Studio\managed-engines\privacy160-*\
echo.
dir /b "%OUT%\v8.dll" 2>nul
dir /b "%OUT%\chrome.dll" 2>nul
pause
