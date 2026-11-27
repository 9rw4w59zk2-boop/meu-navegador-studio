param([Parameter(Mandatory)][string]$Source, [Parameter(Mandatory)][string]$Destination)
$ErrorActionPreference = 'Stop'
function Get-PayloadDigest([string]$Path) {
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
        $stream = [IO.File]::OpenRead($Path)
        try { return [Convert]::ToBase64String($sha.ComputeHash($stream)) }
        finally { $stream.Dispose() }
    } finally { $sha.Dispose() }
}
try {
    $sourceRoot = (Get-Item -LiteralPath $Source).FullName.TrimEnd('\') + '\'
    $destRoot = (Get-Item -LiteralPath $Destination).FullName.TrimEnd('\') + '\'
    if ($sourceRoot -eq $destRoot -or !(Test-Path -LiteralPath (Join-Path $sourceRoot 'resources\app\package.json'))) {
        throw 'Invalid installer staging directory'
    }
    foreach ($entry in (Get-ChildItem -LiteralPath $sourceRoot -Recurse -File -Force)) {
        if (!$entry.FullName.StartsWith($sourceRoot, [StringComparison]::OrdinalIgnoreCase)) {
            throw 'File outside installer staging directory'
        }
        $relative = $entry.FullName.Substring($sourceRoot.Length)
        $target = Join-Path $destRoot $relative
        $digest = Get-PayloadDigest $entry.FullName
        if ((Test-Path -LiteralPath $target -PathType Leaf) -and
            (Get-PayloadDigest $target) -eq $digest) { continue }
        [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target)) | Out-Null
        $inputStream = [IO.File]::OpenRead($entry.FullName)
        try {
            $outputStream = [IO.File]::Create($target)
            try { $inputStream.CopyTo($outputStream) } finally { $outputStream.Dispose() }
        } finally { $inputStream.Dispose() }
        if ((Get-PayloadDigest $target) -ne $digest) {
            throw 'Installed file failed integrity verification'
        }
    }
    exit 0
} catch { exit 1 }
