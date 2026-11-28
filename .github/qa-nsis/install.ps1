$ErrorActionPreference='Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') { throw 'Exige runner Windows descartável do GitHub.' }
$desktop=[Environment]::GetFolderPath('Desktop')
$link=Join-Path $desktop 'Meu Navegador Studio.lnk'
$catalog=Join-Path $env:LOCALAPPDATA 'Meu Navegador Studio'
if ((Test-Path $link) -or (Test-Path $catalog)) {throw 'O runner já contém dados do Studio.'}
$version=if($env:QA_SCENARIO -eq 'limpa'){'0.4.10-rc.1'}else{'0.4.9'}
$p=Start-Process (Join-Path $env:QA_ASSETS "Meu-Navegador-Studio-Setup-$version.exe") -ArgumentList '/S','/currentuser' -Wait -PassThru
if($p.ExitCode -ne 0 -or !(Test-Path $link)){throw "Instalação silenciosa sem confirmação. ExitCode=$($p.ExitCode)"}
$env:QA_EXE=(New-Object -ComObject WScript.Shell).CreateShortcut($link).TargetPath
if(!(Test-Path $env:QA_EXE)){throw 'Atalho sem destino instalado.'}
Write-Output "Instalação silenciosa $version e atalho confirmados."
$dir=Split-Path $env:QA_EXE
Copy-Item -LiteralPath (Join-Path $dir 'resources/app/node_modules/playwright-core') -Destination (Join-Path $env:RUNNER_TEMP 'qa-playwright') -Recurse
node .github/qa-nsis/data.mjs
if ($LASTEXITCODE){exit $LASTEXITCODE}
$registry='HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall'
$entry=@(Get-ChildItem $registry | Get-ItemProperty | Where-Object { $_.DisplayName -like 'Meu Navegador Studio*' -and $_.UninstallString -like "*$dir\*" })
if($entry.Count -ne 1 -or $entry[0].DisplayVersion -ne '0.4.10-rc.1'){throw "Registro RC inesperado: $($entry.DisplayVersion)"}
$uni=@(Get-ChildItem -LiteralPath $dir -Filter '*Uninstall*.exe' -File)
if($uni.Count -ne 1){throw 'Desinstalador ausente ou ambíguo.'}
$p=Start-Process $uni[0].FullName -ArgumentList '/S','/currentuser' -Wait -PassThru
if($p.ExitCode -ne 0){throw "Desinstalação falhou: $($p.ExitCode)"}
$limit=(Get-Date).AddSeconds(60)
while((Test-Path $env:QA_EXE) -and (Get-Date) -lt $limit){Start-Sleep -Milliseconds 500}
if((Test-Path $env:QA_EXE) -or (Test-Path $link) -or (Test-Path $entry[0].PSPath)){throw 'Executável, atalho ou registro ainda presente.'}
if(!(Test-Path (Join-Path $catalog (Get-Content "$env:RUNNER_TEMP/qa-sentinel.txt" -Raw).Trim()))){throw 'Marcador de perfil perdido na desinstalação.'}
$files=Get-Content "$env:RUNNER_TEMP/qa-preservation.json" -Raw | ConvertFrom-Json
foreach($f in $files){
  if((Get-FileHash -LiteralPath (Join-Path $catalog $f.file) -Algorithm SHA256).Hash -ne $f.hash){throw 'Arquivo de dados divergente após desinstalação.'}
}
Write-Output "$($files.Count) arquivos de dados preservados com SHA-256 idêntico após desinstalar."
"PASS: $env:QA_SCENARIO; inicialização, fechamento, persistência e remoção NSIS confirmados." | Tee-Object -FilePath $env:GITHUB_STEP_SUMMARY -Append
