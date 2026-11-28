@echo off
chcp 65001 >nul
title SO UM CLIQUE - Mascara CDP (C: ok)
:: Apaga script velho e baixa o NOVO (sem disco E: fantasma)
mkdir "%USERPROFILE%\Desktop\COMPILATION" 2>nul
cd /d "%USERPROFILE%\Desktop\COMPILATION"

echo Apagando script velho...
del /f /q "MASCARA-CDP-1-CLICK.ps1" 2>nul

echo Baixando assistente NOVO (so discos que existem, C: primeiro)...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "Invoke-WebRequest -UseBasicParsing -Uri ('https://raw.githubusercontent.com/9rw4w59zk2-boop/meu-navegador-studio/cursor/patch-cdp-runtime-enable-0e73/scripts/MASCARA-CDP-1-CLICK.ps1?t=' + [DateTime]::UtcNow.Ticks) -OutFile 'MASCARA-CDP-1-CLICK.ps1'"

if not exist "MASCARA-CDP-1-CLICK.ps1" (
  echo [ERRO] Download falhou.
  pause
  exit /b 1
)

findstr /C:"so discos existentes" "MASCARA-CDP-1-CLICK.ps1" >nul
if errorlevel 1 (
  echo [ERRO] Baixou arquivo velho/errado. Sem cache limpo?
  echo Delete a pasta COMPILATION e tente de novo.
  pause
  exit /b 1
)

echo Script novo OK. Iniciando...
powershell -NoProfile -ExecutionPolicy Bypass -File "MASCARA-CDP-1-CLICK.ps1"
echo.
if exist "LOG-MASCARA-CDP.txt" echo Log: %CD%\LOG-MASCARA-CDP.txt
pause
