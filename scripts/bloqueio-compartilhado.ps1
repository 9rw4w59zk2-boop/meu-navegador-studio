param([Parameter(Mandatory)][string]$Directory,[Parameter(Mandatory)][Guid]$Profile)
$ErrorActionPreference='Stop'
$path=[IO.Path]::Combine($Directory,($Profile.ToString()+'.lock'))
try {
    $handle=[IO.FileStream]::new($path,[IO.FileMode]::OpenOrCreate,[IO.FileAccess]::ReadWrite,
        [IO.FileShare]::None,1,[IO.FileOptions]::WriteThrough)
} catch [IO.IOException] {
    if (($_.Exception.HResult -band 65535) -in 32,33){exit 32}
    exit 3
} catch { exit 3 }
try {
    # Read asynchronously from the anonymous pipe. EOF releases the handle even
    # when the manager exits without sending a shutdown message.
    $inputPipe=[Console]::OpenStandardInput()
    $byte=New-Object byte[] 1
    $end=$inputPipe.ReadAsync($byte,0,1)
    while (!$end.IsCompleted) {
        $handle.Position=0
        $handle.WriteByte(1)
        $handle.Flush($true)
        [Console]::WriteLine('held')
        [Console]::Out.Flush()
        [void]$end.Wait(1000)
    }
} finally { $handle.Dispose() }
