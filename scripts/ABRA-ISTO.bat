@echo off
chcp 65001 >nul
setlocal
set "HERE=%~dp0"
set "LOG=%HERE%LOG-MASCARA-CDP.txt"
echo ==== %DATE% %TIME% ==== > "%LOG%"
echo Pasta=%HERE%>> "%LOG%"
echo.>> "%LOG%"
dir /b "%HERE%" >> "%LOG%" 2>&1
echo.>> "%LOG%"

if not exist "%HERE%aplicar-patch-cdp-runtime.py" (
  echo FALTOU: aplicar-patch-cdp-runtime.py>> "%LOG%"
  echo.
  echo [ERRO] Faltou aplicar-patch-cdp-runtime.py nesta pasta.
  echo Abra o arquivo LOG-MASCARA-CDP.txt que acabou de ser criado.
  echo.
  notepad "%LOG%"
  pause
  exit /b 1
)
if not exist "%HERE%chromium160-cdp-runtime-enable.patch" (
  echo FALTOU: chromium160-cdp-runtime-enable.patch>> "%LOG%"
  echo [ERRO] Faltou o .patch nesta pasta.
  notepad "%LOG%"
  pause
  exit /b 1
)

echo Arquivos OK. Chamando COMPILAR...>> "%LOG%"
if exist "%HERE%1-RODE-AQUI.bat" (
  call "%HERE%1-RODE-AQUI.bat"
) else if exist "%HERE%COMPILAR-MASCARA-CDP.bat" (
  call "%HERE%COMPILAR-MASCARA-CDP.bat"
) else (
  echo FALTOU o bat principal>> "%LOG%"
  echo [ERRO] Nao achei 1-RODE-AQUI.bat nem COMPILAR-MASCARA-CDP.bat
  notepad "%LOG%"
  pause
  exit /b 1
)
echo Fim call, errorlevel=%ERRORLEVEL%>> "%LOG%"
pause
