param(
  [Parameter(Mandatory)][ValidateSet('idle','ready','close','network','profilePath')][string]$Action,
  [Parameter(Mandatory)][string]$Executable,
  [int]$BrowserId,
  [string]$ProfileDirectory
)
$ErrorActionPreference = 'Stop'
if ($Action -eq 'profilePath') {
  # Preserve the leaf (profile UUID) when shortening the absolute path.
  $fs = New-Object -ComObject Scripting.FileSystemObject
  $folder = $fs.GetFolder($ProfileDirectory)
  $candidate = [IO.Path]::Combine($folder.ParentFolder.ShortPath,$folder.Name)
  if ($candidate.Length -ge $ProfileDirectory.Length) { $candidate = $folder.ShortPath }
  [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
  [Console]::Write($candidate)
  exit 0
}
if ($Action -eq 'idle') {
  if (!(Test-Path -LiteralPath $ProfileDirectory -PathType Container)) { exit 0 }
  $filesystem = New-Object -ComObject Scripting.FileSystemObject
  $destination = $filesystem.GetFolder($ProfileDirectory).ShortPath
  foreach ($item in Get-CimInstance Win32_Process -Filter "Name='chrome.exe'") {
    if ($item.CommandLine -match '(?:^|\s)--type=') { continue }
    if ($item.CommandLine -match '(?i)"--user-data-dir=([^"]+)"|--user-data-dir="([^"]+)"|--user-data-dir=([^\s"]+)') {
      $candidate = @($Matches[1],$Matches[2],$Matches[3]) -ne $null | Select-Object -First 1
      if ($candidate -and (Test-Path -LiteralPath $candidate -PathType Container) -and
          $filesystem.GetFolder($candidate).ShortPath -eq $destination) { exit 3 }
    }
  }
  exit 0
}
$browser = Get-Process -Id $BrowserId -ErrorAction SilentlyContinue
if (!$browser) { if ($Action -eq 'close') { exit 0 }; exit 4 }
if ($browser.Path -ne $Executable) { exit 4 }
if ($Action -eq 'network') {
  $rootStart = $browser.StartTime
  foreach ($item in Get-CimInstance Win32_Process -Filter "ParentProcessId=$BrowserId AND Name='chrome.exe'") {
    if ($item.ExecutablePath -eq $Executable -and $item.CreationDate -ge $rootStart -and
        $item.CommandLine -match '(?:^|\s)--utility-sub-type=network\.mojom\.NetworkService(?:\s|$)') {
      $item.ProcessId
    }
  }
  if ($browser.HasExited) { exit 4 }
  exit 0
}
$deadline = [DateTime]::UtcNow.AddSeconds(12)
$initialCpu = $browser.TotalProcessorTime
$requested = @{}
while ([DateTime]::UtcNow -lt $deadline) {
  $browser.Refresh()
  if ($browser.HasExited) { if ($Action -eq 'close') { exit 0 }; exit 4 }
  $handle = $browser.MainWindowHandle
  if ($handle -ne [IntPtr]::Zero) {
    if ($Action -eq 'ready') { exit 0 }
    if (!$requested.ContainsKey($handle)) {
      if ($browser.CloseMainWindow()) { $requested[$handle] = $true }
    }
  }
  Start-Sleep -Milliseconds 125
}
if ($Action -eq 'close' -and $requested.Count -gt 0) {
  $browser.Refresh()
  if ($browser.HasExited) { exit 0 }
  if ($browser.MainWindowHandle -eq [IntPtr]::Zero) { exit 7 }
  exit 6
}
# Distinguish a live browser doing startup work from one that made no progress.
# This is a request for one more window check, never proof of readiness.
if ($Action -eq 'ready') {
  $browser.Refresh()
  if ($browser.HasExited) { exit 4 }
  if ($browser.MainWindowHandle -ne [IntPtr]::Zero) { exit 0 }
  if ($browser.TotalProcessorTime -gt $initialCpu) { exit 8 }
}
exit 5
