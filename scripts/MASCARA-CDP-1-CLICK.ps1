#Requires -Version 5.1
# ASCII-only on purpose: Windows PowerShell 5.1 misreads UTF-8 fancy chars.
$ErrorActionPreference = 'Stop'
$Host.UI.RawUI.WindowTitle = 'Meu Navegador Studio - Mascara CDP 1-CLICK'

function Write-Step($t) { Write-Host ''; Write-Host ("=== {0} ===" -f $t) -ForegroundColor Cyan }
function Write-Ok($t) { Write-Host ("[OK] {0}" -f $t) -ForegroundColor Green }
function Write-Warn($t) { Write-Host ("[AVISO] {0}" -f $t) -ForegroundColor Yellow }
function Write-Err($t) { Write-Host ("[ERRO] {0}" -f $t) -ForegroundColor Red }

$PackDir = [System.IO.Path]::Combine($env:USERPROFILE, 'Desktop\COMPILATION')
$Log = [System.IO.Path]::Combine($PackDir, 'LOG-MASCARA-CDP.txt')
[void][System.IO.Directory]::CreateDirectory($PackDir)
function Log($t) {
  $line = '[{0}] {1}' -f (Get-Date -Format 'HH:mm:ss'), $t
  Add-Content -LiteralPath $Log -Value $line -Encoding ASCII
}
Set-Content -LiteralPath $Log -Value 'inicio' -Encoding ASCII

Write-Host ''
Write-Host '============================================================'
Write-Host '  MASCARA CDP (hasCDP) - 1 CLIQUE'
Write-Host '============================================================'
Write-Host 'Altera o V8 do Chromium e recompila (nao e build limpo).'
Write-Host ("Pasta: {0}" -f $PackDir)
Write-Host ("Log: {0}" -f $Log)
Write-Host ''

Write-Step 'Preparando arquivos do pacote'
$base = 'https://raw.githubusercontent.com/9rw4w59zk2-boop/meu-navegador-studio/cursor/patch-cdp-runtime-enable-0e73'
$need = @(
  @{ Rel = 'scripts/aplicar-patch-cdp-runtime.py'; Name = 'aplicar-patch-cdp-runtime.py' },
  @{ Rel = 'resources/native/chromium160-cdp-runtime-enable.patch'; Name = 'chromium160-cdp-runtime-enable.patch' }
)
foreach ($f in $need) {
  $out = [System.IO.Path]::Combine($PackDir, $f.Name)
  if ([System.IO.File]::Exists($out)) {
    Write-Ok ("Ja tem {0}" -f $f.Name)
    continue
  }
  Write-Host ("Baixando {0} ..." -f $f.Name)
  try {
    Invoke-WebRequest -Uri ($base + '/' + $f.Rel) -OutFile $out -UseBasicParsing
    Write-Ok ("Baixou {0}" -f $f.Name)
    Log ("baixou {0}" -f $f.Name)
  } catch {
    Write-Err ("Download falhou: {0}" -f $_.Exception.Message)
    Read-Host 'Enter para sair'
    exit 1
  }
}

$PyScript = [System.IO.Path]::Combine($PackDir, 'aplicar-patch-cdp-runtime.py')

Write-Step 'Procurando Python'
$py = $null
foreach ($c in @('py', 'python', 'python3')) {
  $cmd = Get-Command $c -ErrorAction SilentlyContinue
  if ($cmd) { $py = $cmd.Source; break }
}
if (-not $py) {
  Write-Err 'Python nao encontrado no PATH.'
  Read-Host 'Enter para sair'
  exit 1
}
Write-Ok ("Python: {0}" -f $py)

Write-Step 'Procurando Chromium SRC'
$script:MarkerRel = 'v8\src\inspector\v8-runtime-agent-impl.cc'
$candidates = New-Object System.Collections.Generic.List[string]

function Test-ChromiumSrc([string]$g) {
  if (-not $g) { return $false }
  try {
    return [System.IO.File]::Exists([System.IO.Path]::Combine($g, $script:MarkerRel))
  } catch { return $false }
}

# Known path on this machine layout
foreach ($g in @(
    'C:\src\chromium\src',
    'C:\chromium\src',
    'D:\chromium\src',
    [System.IO.Path]::Combine($env:USERPROFILE, 'chromium\src')
  )) {
  if (Test-ChromiumSrc $g) { [void]$candidates.Add($g) }
}

$existingDrives = @()
try {
  $existingDrives = @(Get-PSDrive -PSProvider FileSystem -ErrorAction SilentlyContinue |
    Where-Object { $null -ne $_.Used -or $null -ne $_.Free } |
    Select-Object -ExpandProperty Name)
} catch {}
$existingDrives = @($existingDrives | Where-Object { $_ -eq 'C' }) + @($existingDrives | Where-Object { $_ -ne 'C' })
Write-Host ('Discos: ' + (($existingDrives | ForEach-Object { "$_`:" }) -join ', '))

if ($candidates.Count -eq 0) {
  foreach ($d in $existingDrives) {
    foreach ($rel in @('src\chromium\src', 'chromium\src', 'src')) {
      $g = [System.IO.Path]::Combine(($d + ':\'), $rel)
      if (Test-ChromiumSrc $g) { [void]$candidates.Add($g) }
    }
  }
}

if ($candidates.Count -eq 0) {
  Write-Warn 'Nao achei automatico. Cole o SRC (pasta com v8).'
  Write-Host 'Exemplo: C:\src\chromium\src'
  $manual = Read-Host 'SRC'
  if (Test-ChromiumSrc $manual) { [void]$candidates.Add($manual) }
  else {
    Write-Err 'Caminho invalido.'
    Read-Host 'Enter para sair'
    exit 1
  }
}

Write-Host 'Encontrei:'
for ($i = 0; $i -lt $candidates.Count; $i++) {
  Write-Host ('  [{0}] {1}' -f ($i + 1), $candidates[$i])
}
$pick = 1
if ($candidates.Count -gt 1) {
  $raw = Read-Host 'Escolha o numero do SRC (Enter = 1)'
  if ($raw) { $pick = [int]$raw }
}
$Src = $candidates[$pick - 1]
Write-Ok ("SRC = {0}" -f $Src)
Log ("SRC={0}" -f $Src)

Write-Step 'Procurando OUT'
$outCandidates = New-Object System.Collections.Generic.List[string]
$outRoot = [System.IO.Path]::Combine($Src, 'out')
if ([System.IO.Directory]::Exists($outRoot)) {
  Get-ChildItem -LiteralPath $outRoot -Directory -ErrorAction SilentlyContinue | ForEach-Object {
    $bn = [System.IO.Path]::Combine($_.FullName, 'build.ninja')
    if ([System.IO.File]::Exists($bn)) { [void]$outCandidates.Add($_.FullName) }
  }
}
$preferred = $outCandidates | Where-Object { $_ -match 'Privacy160|privacy160|Release|Default' } | Select-Object -First 1
if (-not $preferred -and $outCandidates.Count -gt 0) { $preferred = $outCandidates[0] }
if (-not $preferred) {
  Write-Err ('Nao achei out\\*\\build.ninja sob {0}' -f $outRoot)
  Write-Host 'Se a pasta out estiver noutro lugar, cole o caminho completo do OUT:'
  $manualOut = Read-Host 'OUT'
  if (-not [System.IO.File]::Exists([System.IO.Path]::Combine($manualOut, 'build.ninja'))) {
    Read-Host 'Enter para sair'
    exit 1
  }
  $preferred = $manualOut
}
if ($outCandidates.Count -gt 1) {
  Write-Host 'Builds:'
  for ($i = 0; $i -lt $outCandidates.Count; $i++) {
    $mark = ''
    if ($outCandidates[$i] -eq $preferred) { $mark = ' (sugerido)' }
    Write-Host ('  [{0}] {1}{2}' -f ($i + 1), $outCandidates[$i], $mark)
  }
  $def = ([array]::IndexOf($outCandidates.ToArray(), $preferred)) + 1
  $raw = Read-Host ("Escolha o OUT (Enter = {0})" -f $def)
  if ($raw) { $preferred = $outCandidates[[int]$raw - 1] }
}
$OutDir = $preferred
Write-Ok ("OUT = {0}" -f $OutDir)
Log ("OUT={0}" -f $OutDir)

Write-Step 'Procurando ninja'
$ninja = $null
foreach ($c in @('autoninja', 'ninja')) {
  $cmd = Get-Command $c -ErrorAction SilentlyContinue
  if ($cmd) { $ninja = $cmd.Source; break }
}
$localNinja = [System.IO.Path]::Combine($Src, 'third_party\ninja\ninja.exe')
if (-not $ninja -and [System.IO.File]::Exists($localNinja)) { $ninja = $localNinja }
$skipBuild = $false
if (-not $ninja) {
  Write-Warn 'Ninja nao encontrado. Vou so aplicar o patch.'
  $skipBuild = $true
} else {
  Write-Ok ("Ninja: {0}" -f $ninja)
}

Write-Step 'Confirmacao'
Write-Host ("SRC: {0}" -f $Src)
Write-Host ("OUT: {0}" -f $OutDir)
$ok = Read-Host 'Digite S para continuar'
if ($ok -notin @('S', 's')) {
  Write-Host 'Cancelado.'
  exit 0
}

Write-Step 'Aplicando patch'
& $py $PyScript $Src
if ($LASTEXITCODE -ne 0) {
  Write-Err ("Patch falhou: {0}" -f $LASTEXITCODE)
  Read-Host 'Enter para sair'
  exit 1
}
Write-Ok 'Patch aplicado'
Log 'patch ok'

$builtDll = $null
if (-not $skipBuild) {
  Write-Step 'Compilando (pode demorar)'
  $target = 'v8'
  & $ninja -C $OutDir $target
  if ($LASTEXITCODE -ne 0) {
    Write-Warn 'Alvo v8 falhou. Tentando chrome...'
    $target = 'chrome'
    & $ninja -C $OutDir $target
    if ($LASTEXITCODE -ne 0) {
      Write-Err 'Compilacao falhou. Patch ja esta no source.'
      Read-Host 'Enter para sair'
      exit 1
    }
  }
  Write-Ok ("Build {0} OK" -f $target)
  foreach ($name in @('v8.dll', 'chrome.dll')) {
    $p = [System.IO.Path]::Combine($OutDir, $name)
    if ([System.IO.File]::Exists($p)) { $builtDll = $p; break }
  }
}

Write-Step 'Motor do Studio'
$engines = [System.IO.Path]::Combine($env:LOCALAPPDATA, 'Meu Navegador Studio\managed-engines')
$engineDir = $null
if ([System.IO.Directory]::Exists($engines)) {
  $engineDir = Get-ChildItem -LiteralPath $engines -Directory -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -like 'privacy160-*' } |
    Sort-Object LastWriteTime -Descending |
    Select-Object -First 1
}
if ($engineDir) { Write-Ok ("Motor: {0}" -f $engineDir.FullName) }
else { Write-Warn ("Nao achei privacy160 em {0}" -f $engines) }

if ($builtDll -and $engineDir) {
  $destName = [System.IO.Path]::GetFileName($builtDll)
  $dest = [System.IO.Path]::Combine($engineDir.FullName, $destName)
  Write-Host ("DLL: {0}" -f $builtDll)
  Write-Host ("Destino: {0}" -f $dest)
  $copy = Read-Host 'Fechou o Studio? Digite S para COPIAR a DLL'
  if ($copy -in @('S', 's')) {
    if ([System.IO.File]::Exists($dest)) {
      Copy-Item -LiteralPath $dest -Destination ($dest + '.bak') -Force
    }
    Copy-Item -LiteralPath $builtDll -Destination $dest -Force
    Write-Ok ("Copiado {0}" -f $destName)
  }
} elseif ($builtDll) {
  Write-Host ("DLL pronta: {0}" -f $builtDll)
}

Write-Step 'Pronto'
Write-Host '1 - Abra perfil AVANCADO no Studio'
Write-Host '2 - Teste o site do hasCDP'
Write-Host ("Log: {0}" -f $Log)
Log 'fim ok'
Read-Host 'Enter para fechar'
