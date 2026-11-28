@echo off
chcp 65001 >nul
title SO UM CLIQUE - Mascara CDP
:: Este unico arquivo basta: baixa o resto e abre o assistente.
mkdir "%USERPROFILE%\Desktop\COMPILATION" 2>nul
cd /d "%USERPROFILE%\Desktop\COMPILATION"

echo Baixando assistente ATUALIZADO...
del /f /q "MASCARA-CDP-1-CLICK.ps1" 2>nul
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "Invoke-WebRequest -UseBasicParsing -Uri 'https://raw.githubusercontent.com/9rw4w59zk2-boop/meu-navegador-studio/cursor/patch-cdp-runtime-enable-0e73/scripts/MASCARA-CDP-1-CLICK.ps1' -OutFile 'MASCARA-CDP-1-CLICK.ps1'"
if not exist "MASCARA-CDP-1-CLICK.ps1" (
  echo [ERRO] Download falhou. Sem internet ou GitHub bloqueado.
  pause
  exit /b 1
)

echo Iniciando...
powershell -NoProfile -ExecutionPolicy Bypass -File "MASCARA-CDP-1-CLICK.ps1"
echo.
if exist "LOG-MASCARA-CDP.txt" (
  echo Log: %CD%\LOG-MASCARA-CDP.txt
)
pause
