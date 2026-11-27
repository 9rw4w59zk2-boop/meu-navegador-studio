$ErrorActionPreference = 'Stop'
$project = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$electron = Join-Path $project 'node_modules\electron\dist\electron.exe'
$bundle = Join-Path $project 'dist\main.cjs'
if (!(Test-Path -LiteralPath $electron) -or !(Test-Path -LiteralPath $bundle)) {
    throw 'Execute npm.cmd ci e npm.cmd run build nesta pasta antes de abrir o laboratório.'
}
if (!(Test-Path -LiteralPath (Join-Path $project 'runtime\Privacy160\chrome.exe'))) {
    throw 'Prepare o motor de laboratorio com python scripts/compilar-offscreen-lab.py.'
}
$catalog = Join-Path $env:LOCALAPPDATA 'Meu Navegador Studio'
Start-Process -FilePath $electron -WorkingDirectory $project -ArgumentList ('"--user-data-dir=' + $catalog + '" .') -WindowStyle Normal

