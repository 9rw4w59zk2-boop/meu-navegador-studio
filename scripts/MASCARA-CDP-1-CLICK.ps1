#Requires -Version 5.1
$ErrorActionPreference = 'Stop'
$Host.UI.RawUI.WindowTitle = 'Meu Navegador Studio - Mascara CDP 1-CLICK'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

function Write-Step($t) { Write-Host ""; Write-Host "=== $t ===" -ForegroundColor Cyan }
function Write-Ok($t) { Write-Host "[OK] $t" -ForegroundColor Green }
function Write-Warn($t) { Write-Host "[AVISO] $t" -ForegroundColor Yellow }
function Write-Err($t) { Write-Host "[ERRO] $t" -ForegroundColor Red }

$PackDir = Join-Path $env:USERPROFILE 'Desktop\COMPILATION'
$Log = Join-Path $PackDir 'LOG-MASCARA-CDP.txt'
New-Item -ItemType Directory -Force -Path $PackDir | Out-Null
function Log($t) { Add-Content -LiteralPath $Log -Value ("[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $t) }
'' | Set-Content -LiteralPath $Log -Encoding UTF8
Log "inicio 1-CLICK"

Write-Host ""
Write-Host "============================================================"
Write-Host "  MASCARA CDP (hasCDP) - 1 CLIQUE"
Write-Host "============================================================"
Write-Host "Isto altera o V8 do Chromium e recompila (nao e build limpo)."
Write-Host "Pasta de trabalho: $PackDir"
Write-Host "Log: $Log"
Write-Host ""

# ---- 1) Garantir arquivos do pacote (baixa do GitHub se faltar) ----
Write-Step "Preparando arquivos do pacote"
$base = 'https://raw.githubusercontent.com/9rw4w59zk2-boop/meu-navegador-studio/cursor/patch-cdp-runtime-enable-0e73'
$need = @(
  @{ Rel = 'scripts/aplicar-patch-cdp-runtime.py'; Name = 'aplicar-patch-cdp-runtime.py' },
  @{ Rel = 'resources/native/chromium160-cdp-runtime-enable.patch'; Name = 'chromium160-cdp-runtime-enable.patch' }
)
foreach ($f in $need) {
  $out = Join-Path $PackDir $f.Name
  if (Test-Path -LiteralPath $out) {
    Write-Ok "Ja tem $($f.Name)"
    continue
  }
  Write-Host "Baixando $($f.Name) ..."
  try {
    Invoke-WebRequest -Uri ($base + '/' + $f.Rel) -OutFile $out -UseBasicParsing
    Write-Ok "Baixou $($f.Name)"
    Log "baixou $($f.Name)"
  } catch {
    Write-Err "Nao consegui baixar $($f.Name): $($_.Exception.Message)"
    Log "falha download $($f.Name): $($_.Exception.Message)"
    Write-Host "Coloque o arquivo manualmente em $PackDir e rode de novo."
    Read-Host 'Enter para sair'
    exit 1
  }
}

$PyScript = Join-Path $PackDir 'aplicar-patch-cdp-runtime.py'

# ---- 2) Python ----
Write-Step "Procurando Python"
$py = $null
foreach ($c in @('py', 'python', 'python3')) {
  $cmd = Get-Command $c -ErrorAction SilentlyContinue
  if ($cmd) { $py = $cmd.Source; break }
}
if (-not $py) {
  Write-Err "Python nao encontrado no PATH."
  Write-Host "Instale em https://www.python.org/downloads/ e marque Add to PATH."
  Log 'sem python'
  Read-Host 'Enter para sair'
  exit 1
}
Write-Ok "Python: $py"
Log "python=$py"

# ---- 3) Achar SRC Chromium (so discos que EXISTEM; C: primeiro) ----
Write-Step "Procurando pasta do Chromium (v8) — so discos existentes"
$script:MarkerRel = 'v8\src\inspector\v8-runtime-agent-impl.cc'
$candidates = New-Object System.Collections.Generic.List[string]

# Nunca use Join-Path do PowerShell em caminhos de disco inexistente (ele explode).
function Combine-Safe([string]$a, [string]$b) {
  return [System.IO.Path]::Combine($a, $b)
}
function Test-ChromiumSrc([string]$g) {
  if (-not $g) { return $false }
  try {
    $full = Combine-Safe $g $script:MarkerRel
    return [System.IO.File]::Exists($full)
  } catch {
    return $false
  }
}

$existingDrives = @(Get-PSDrive -PSProvider FileSystem -ErrorAction SilentlyContinue |
  Where-Object { $_.Used -ne $null -or $_.Free -ne $null } |
  Select-Object -ExpandProperty Name)
# C: primeiro
$existingDrives = @($existingDrives | Where-Object { $_ -eq 'C' }) + @($existingDrives | Where-Object { $_ -ne 'C' })
Write-Host ("Discos encontrados: " + (($existingDrives | ForEach-Object { $_ + ':' }) -join ', '))
Log ("drives=" + ($existingDrives -join ','))

$guesses = New-Object System.Collections.Generic.List[string]
foreach ($d in $existingDrives) {
  $root = $d + ':\'
  foreach ($rel in @(
      'chromium\src', 'src\chromium\src', 'src', 'dev\chromium\src', 'build\chromium\src',
      'code\chromium\src', 'work\chromium\src', 'Privacy160\src', 'privacy160\src'
    )) {
    $guesses.Add((Combine-Safe $root $rel))
  }
}
foreach ($rel in @('chromium\src', 'Desktop\chromium\src', 'Documents\chromium\src')) {
  $guesses.Add((Combine-Safe $env:USERPROFILE $rel))
}
if ($env:CHROMIUM_DIR) { $guesses.Insert(0, $env:CHROMIUM_DIR) }
if ($env:CHROMIUM_SRC) { $guesses.Insert(0, $env:CHROMIUM_SRC) }

foreach ($g in $guesses) {
  if (Test-ChromiumSrc $g) {
    if (-not $candidates.Contains($g)) { $candidates.Add($g) }
  }
}

# Busca rasa so nos discos existentes
if ($candidates.Count -eq 0) {
  Write-Warn "Nao achei nos caminhos tipicos. Buscando (pode levar 1-3 min)..."
  foreach ($d in $existingDrives) {
    $root = $d + ':\'
    Write-Host "  varrendo $root ..."
    try {
      Get-ChildItem -Path $root -Directory -ErrorAction SilentlyContinue | ForEach-Object {
        $lvl1 = $_.FullName
        foreach ($name in @('chromium', 'src', 'build', 'dev', 'code', 'work', 'Privacy160', 'privacy160')) {
          $p = Combine-Safe $lvl1 $name
          foreach ($t in @((Combine-Safe $p 'src'), $p, (Combine-Safe $p 'chromium\src'))) {
            if (Test-ChromiumSrc $t) {
              if (-not $candidates.Contains($t)) { $candidates.Add($t) }
            }
          }
        }
      }
    } catch { }
    if ($candidates.Count -gt 0) { break }
  }
}

if ($candidates.Count -eq 0) {
  Write-Warn "Nao achei automatico. Cole o caminho SRC (pasta que contem a pasta v8)."
  Write-Host "Exemplo: D:\chromium\src"
  $manual = Read-Host "SRC"
  if (Test-ChromiumSrc $manual) {
    $candidates.Add($manual)
  } else {
    Write-Err "Esse caminho nao tem v8\src\inspector\v8-runtime-agent-impl.cc"
    Write-Host "Sem a arvore do Chromium 160 NAO da para patchar."
    Log "sem SRC manual=$manual"
    Read-Host 'Enter para sair'
    exit 1
  }
}

Write-Host "Encontrei:"
for ($i = 0; $i -lt $candidates.Count; $i++) {
  Write-Host ("  [{0}] {1}" -f ($i + 1), $candidates[$i])
}
$pick = 1
if ($candidates.Count -gt 1) {
  $raw = Read-Host "Escolha o numero do SRC (Enter = 1)"
  if ($raw) { $pick = [int]$raw }
}
$Src = $candidates[$pick - 1]
Write-Ok "SRC = $Src"
Log "SRC=$Src"

# ---- 4) Achar OUT ----
Write-Step "Procurando pasta de build (out)"
$outCandidates = New-Object System.Collections.Generic.List[string]
$outRoot = Join-Path $Src 'out'
if (Test-Path -LiteralPath $outRoot) {
  Get-ChildItem -LiteralPath $outRoot -Directory -ErrorAction SilentlyContinue | ForEach-Object {
    $bn = Join-Path $_.FullName 'build.ninja'
    if (Test-Path -LiteralPath $bn) { $outCandidates.Add($_.FullName) }
  }
}
# Prefer Privacy160
$preferred = $outCandidates | Where-Object { $_ -match 'Privacy160|privacy160|Release|Default' } | Select-Object -First 1
if (-not $preferred -and $outCandidates.Count -gt 0) { $preferred = $outCandidates[0] }

if (-not $preferred) {
  Write-Err "Nao achei out\*\build.ninja sob $Src\out"
  Log 'sem OUT'
  Read-Host 'Enter para sair'
  exit 1
}

if ($outCandidates.Count -gt 1) {
  Write-Host "Builds encontrados:"
  for ($i = 0; $i -lt $outCandidates.Count; $i++) {
    $mark = ''
    if ($outCandidates[$i] -eq $preferred) { $mark = ' (sugerido)' }
    Write-Host ("  [{0}] {1}{2}" -f ($i + 1), $outCandidates[$i], $mark)
  }
  $def = ([array]::IndexOf($outCandidates.ToArray(), $preferred)) + 1
  $raw = Read-Host "Escolha o OUT (Enter = $def)"
  if ($raw) { $preferred = $outCandidates[[int]$raw - 1] }
}
$Out = $preferred
Write-Ok "OUT = $Out"
Log "OUT=$Out"

# ---- 5) Ninja ----
Write-Step "Procurando ninja / autoninja"
$ninja = $null
foreach ($c in @('autoninja', 'ninja')) {
  $cmd = Get-Command $c -ErrorAction SilentlyContinue
  if ($cmd) { $ninja = $cmd.Source; break }
}
$localNinja = Join-Path $Src 'third_party\ninja\ninja.exe'
if (-not $ninja -and (Test-Path -LiteralPath $localNinja)) { $ninja = $localNinja }
if (-not $ninja) {
  Write-Warn "Ninja nao esta no PATH. Vou aplicar o patch e pular a compilacao."
  Write-Host "Abra o terminal do depot_tools depois e rode: autoninja -C `"$Out`" v8"
  $skipBuild = $true
} else {
  Write-Ok "Ninja: $ninja"
  $skipBuild = $false
}
Log "ninja=$ninja skipBuild=$skipBuild"

# ---- 6) Confirmar ----
Write-Step "Confirmacao"
Write-Host "Vou PATCHAR o V8 em:"
Write-Host "  $Src"
Write-Host "e (se der) compilar em:"
Write-Host "  $Out"
Write-Host ""
$ok = Read-Host "Digite S para continuar"
if ($ok -notin @('S', 's')) {
  Write-Host "Cancelado."
  Log 'cancelado'
  exit 0
}

# ---- 7) Patch ----
Write-Step "Aplicando patch"
& $py $PyScript $Src
if ($LASTEXITCODE -ne 0) {
  Write-Err "Patch falhou (codigo $LASTEXITCODE). Veja $Log"
  Log "patch fail $LASTEXITCODE"
  Read-Host 'Enter para sair'
  exit 1
}
Write-Ok "Patch aplicado"
Log 'patch ok'

# ---- 8) Build ----
$builtDll = $null
if (-not $skipBuild) {
  Write-Step "Compilando (pode demorar)"
  $target = 'v8'
  Write-Host "Tentando alvo: $target"
  & $ninja -C $Out $target
  if ($LASTEXITCODE -ne 0) {
    Write-Warn "Alvo v8 falhou. Tentando chrome..."
    Log 'v8 fail, try chrome'
    $target = 'chrome'
    & $ninja -C $Out $target
    if ($LASTEXITCODE -ne 0) {
      Write-Err "Compilacao falhou. Patch JA foi aplicado no source."
      Log 'build fail'
      Read-Host 'Enter para sair'
      exit 1
    }
  }
  Write-Ok "Build $target OK"
  Log "build $target ok"
  foreach ($name in @('v8.dll', 'chrome.dll')) {
    $p = Join-Path $Out $name
    if (Test-Path -LiteralPath $p) { $builtDll = $p; break }
  }
} else {
  Write-Warn "Compilacao pulada (sem ninja)."
}

# ---- 9) Copiar para o Studio ----
Write-Step "Motor do Studio (managed-engines)"
$engines = Join-Path $env:LOCALAPPDATA 'Meu Navegador Studio\managed-engines'
$engineDir = $null
if (Test-Path -LiteralPath $engines) {
  $engineDir = Get-ChildItem -LiteralPath $engines -Directory -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -like 'privacy160-*' } |
    Sort-Object LastWriteTime -Descending |
    Select-Object -First 1
}
if ($engineDir) {
  Write-Ok "Achei motor: $($engineDir.FullName)"
} else {
  Write-Warn "Nao achei managed-engines\privacy160-* em $engines"
}

if ($builtDll -and $engineDir) {
  $destName = Split-Path $builtDll -Leaf
  $dest = Join-Path $engineDir.FullName $destName
  Write-Host "DLL nova: $builtDll"
  Write-Host "Destino:  $dest"
  $copy = Read-Host "Fechou o Studio? Digite S para COPIAR a DLL (faz .bak)"
  if ($copy -in @('S', 's')) {
    if (Test-Path -LiteralPath $dest) {
      Copy-Item -LiteralPath $dest -Destination ($dest + '.bak') -Force
      Write-Ok "Backup: $dest.bak"
    }
    Copy-Item -LiteralPath $builtDll -Destination $dest -Force
    Write-Ok "Copiado $destName para o motor"
    Log "copied $dest"
  }
} elseif ($builtDll) {
  Write-Host "DLL pronta em: $builtDll"
  Write-Host "Copie manualmente para a pasta do chrome.exe do Privacy160."
}

Write-Step "Pronto"
Write-Host "1) Abra perfil AVANCADO no Studio"
Write-Host "2) Teste o site do hasCDP"
Write-Host "Log salvo em: $Log"
Log 'fim ok'
Read-Host 'Enter para fechar'
