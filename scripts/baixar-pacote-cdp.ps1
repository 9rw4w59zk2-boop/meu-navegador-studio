$ErrorActionPreference = 'Stop'
$dest = Join-Path $env:USERPROFILE 'Desktop\COMPILATION'
New-Item -ItemType Directory -Force -Path $dest | Out-Null
$base = 'https://raw.githubusercontent.com/9rw4w59zk2-boop/meu-navegador-studio/cursor/patch-cdp-runtime-enable-0e73'
$files = @(
  @{url="$base/scripts/1-RODE-AQUI.bat"; name='1-RODE-AQUI.bat'},
  @{url="$base/scripts/COMPILAR-MASCARA-CDP.bat"; name='COMPILAR-MASCARA-CDP.bat'},
  @{url="$base/scripts/ABRA-ISTO.bat"; name='ABRA-ISTO.bat'},
  @{url="$base/scripts/aplicar-patch-cdp-runtime.py"; name='aplicar-patch-cdp-runtime.py'},
  @{url="$base/resources/native/chromium160-cdp-runtime-enable.patch"; name='chromium160-cdp-runtime-enable.patch'},
  @{url="$base/entregas/PASSO-A-PASSO-LEIGO.txt"; name='PASSO-A-PASSO-LEIGO.txt'}
)
foreach ($f in $files) {
  $out = Join-Path $dest $f.name
  Write-Host "Baixando $($f.name) ..."
  Invoke-WebRequest -Uri $f.url -OutFile $out -UseBasicParsing
}
Write-Host ""
Write-Host "Pronto em: $dest"
Write-Host "Agora rode:  ABRA-ISTO.bat"
explorer $dest
