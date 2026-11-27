param([Parameter(Mandatory)][string]$NewDirectory)
$ErrorActionPreference = 'Stop'
$path = [IO.Path]::GetFullPath($NewDirectory)
$stage = Split-Path -Parent $path
if ((Split-Path -Leaf $path) -ne 'contents' -or (Split-Path -Leaf $stage) -notmatch '^\.install-[a-zA-Z0-9]+$' -or
    (Test-Path -LiteralPath $path) -or ((Get-Item -LiteralPath $stage).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw 'Diretorio de instalacao inesperado.'
}
# Only public program files live here. Chromium uses a restricted AppContainer
# for its network process; it must be able to read and execute package files.
$directory = [IO.Directory]::CreateDirectory($path)
$security = $directory.GetAccessControl()
$sandbox = [Security.Principal.SecurityIdentifier]::new('S-1-15-2-2')
$rule = [Security.AccessControl.FileSystemAccessRule]::new($sandbox, 'ReadAndExecute', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
$security.AddAccessRule($rule)
$directory.SetAccessControl($security)
