param([string]$Diretorio = [Environment]::GetFolderPath('DesktopDirectory'))
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$path = Join-Path $Diretorio 'Meu Navegador Studio.lnk'
$wsh = New-Object -ComObject WScript.Shell
$link = $wsh.CreateShortcut($path)
$target = Join-Path $env:WINDIR 'System32\wscript.exe'
$arguments = '"' + (Join-Path $PSScriptRoot 'iniciar.vbs') + '"'
if ((Test-Path -LiteralPath $path) -and ($link.TargetPath -ne $target -or $link.Arguments -ne $arguments)) {
    throw "Ja existe um atalho diferente em $path."
}
$link.TargetPath = $target
$link.Arguments = $arguments
$link.WorkingDirectory = $root
$link.IconLocation = (Join-Path $root 'resources\branding\Meu-Navegador.ico') + ',0'
$link.Description = 'Abrir o gerenciador de perfis'
$link.Save()
Write-Output $path
