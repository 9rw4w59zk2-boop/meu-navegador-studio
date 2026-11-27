[CmdletBinding()]
param(
    [ValidateSet('Janela','Backup','Restaurar','Verificar')][string]$Acao='Janela',
    [string]$Catalogo=(Join-Path $env:APPDATA 'Meu Navegador'),
    [string]$Arquivo,
    [switch]$ConfirmarRestauracao,
    [switch]$ResultadoVerificacao
)
$ErrorActionPreference='Stop'
if($ResultadoVerificacao -and $Acao -ne 'Verificar'){throw 'Modo de resultado incompativel.'}
[AppContext]::SetSwitch('Switch.System.IO.UseLegacyPathHandling',$false)
[AppContext]::SetSwitch('Switch.System.IO.BlockLongPaths',$false)
if($PSVersionTable.PSEdition -eq 'Core'){
    $arguments=@('-NoProfile','-STA','-ExecutionPolicy','Bypass','-File',$PSCommandPath,'-Acao',$Acao,'-Catalogo',$Catalogo)
    if($Arquivo){$arguments+=@('-Arquivo',$Arquivo)}
    if($ConfirmarRestauracao){$arguments+='-ConfirmarRestauracao'}
    if($ResultadoVerificacao){$arguments+='-ResultadoVerificacao'}
    & powershell.exe @arguments
    if($LASTEXITCODE){throw 'A ferramenta do Windows informou uma falha.'}
    return
}
Add-Type -Path (Join-Path $PSScriptRoot 'CatalogueArchive.cs') -ReferencedAssemblies System.Security,System.Core
$Catalogo=[IO.Path]::GetFullPath($Catalogo).TrimEnd('\')
$toolScript=$PSCommandPath
if (![IO.Path]::GetFileName($Catalogo)) {throw 'Escolha uma pasta de catálogo.'}
[CatalogueArchive]::PlainPath($Catalogo)
function Invoke-CatalogueOperation([string]$Mode,[string]$Path) {
    if(!$Path){throw 'Escolha um arquivo de backup.'}
    $path=[IO.Path]::GetFullPath($Path)
    [CatalogueArchive]::PlainPath($path)
    $folders=New-Object -ComObject Scripting.FileSystemObject
    if([IO.Directory]::Exists($Catalogo) -and [IO.Directory]::Exists([IO.Path]::GetDirectoryName($path))){
        $shortCatalog=$folders.GetFolder($Catalogo).ShortPath
        $shortParent=$folders.GetFolder([IO.Path]::GetDirectoryName($path)).ShortPath
        if($shortParent -eq $shortCatalog -or $shortParent.StartsWith($shortCatalog+'\',[StringComparison]::OrdinalIgnoreCase)){
            throw 'Escolha um arquivo fora do catálogo.'
        }
    }
    if ($path.StartsWith($Catalogo+'\',[StringComparison]::OrdinalIgnoreCase) -or $path -eq $Catalogo) {
        throw 'Escolha um arquivo fora do catálogo.'
    }
    if ($Mode -eq 'Verificar'){
        $n=[CatalogueArchive]::Read($path,$nullString)
        if($ResultadoVerificacao){return "MN_BACKUP_VERIFIED:$n"}
        return "Cópia íntegra. $n entradas verificadas nesta conta do Windows."
    }
    $parent=[IO.Path]::GetDirectoryName($Catalogo)
    $gate=$Catalogo+'.manutencao.lock'
    $marker=$Catalogo+'.restauracao-pendente'
    try {$lease=[IO.File]::Open($gate,'OpenOrCreate','ReadWrite','None')}
    catch {throw 'Feche a central, os perfis e outras operações de backup deste catálogo. Tente novamente.'}
    try {
        # Also guard against a previous build or an independently running browser using this catalogue.
        $aliases=@($Catalogo)
        if([IO.Directory]::Exists($Catalogo)){
            $aliases+=$folders.GetFolder($Catalogo).ShortPath
        }
        $project=Split-Path -Parent $PSScriptRoot
        $devElectron=Join-Path $project 'node_modules\electron\dist\electron.exe'
        $installRoot=Split-Path -Parent (Split-Path -Parent $project)
        $installedElectron=Join-Path $installRoot 'Meu Navegador Studio.exe'
        $electron=@($devElectron,$installedElectron) | Where-Object {[IO.File]::Exists($_)} | Select-Object -First 1
        foreach($process in @(Get-CimInstance Win32_Process -Filter "Name='chrome.exe' OR Name='electron.exe' OR Name='Meu Navegador Studio.exe'")){
            $line=$process.CommandLine
            if(!$line){continue}
            if($line -match '"--user-data-dir=([^"]+)"|--user-data-dir="([^"]+)"|--user-data-dir=([^\s"]+)'){
                $profilePath=@($Matches[1],$Matches[2],$Matches[3]) | Where-Object {$_} | Select-Object -First 1
                if([IO.Directory]::Exists($profilePath)){
                    $short=$folders.GetFolder($profilePath).ShortPath
                    if($short -in $aliases -or ($aliases | Where-Object {$short.StartsWith($_+'\',[StringComparison]::OrdinalIgnoreCase)})){
                        throw 'Ainda há uma janela usando este catálogo. Feche-a antes de continuar.'
                    }
                }
            }
            foreach($alias in $aliases){
                if($line.IndexOf($alias+'\chromium160-profiles\',[StringComparison]::OrdinalIgnoreCase) -ge 0 -or
                   ($process.ExecutablePath -eq $electron -and $line.IndexOf($alias,[StringComparison]::OrdinalIgnoreCase) -ge 0)){
                    throw 'Ainda há um processo usando este catálogo. Feche a central e suas janelas e tente novamente.'
                }
            }
            if($Catalogo -eq (Join-Path $env:APPDATA 'Meu Navegador') -and $process.ExecutablePath -eq $electron -and
               $line -notmatch '--user-data-dir=|--type='){
                throw 'A central habitual está aberta. Feche-a e tente novamente.'
            }
        }
        # If power failed during publication, recover the last complete catalogue first.
        if([IO.File]::Exists($marker)){
            $token=[IO.File]::ReadAllText($marker)
            if($token -notmatch '^[0-9a-f]{32}$'){throw "Recuperação interrompida. Preserve a pasta e consulte o guia antes de abrir a central."}
            $old=$Catalogo+'.anterior-'+$token
            $stage=$Catalogo+'.preparacao-'+$token
            if([IO.Directory]::Exists($stage)){
                if([IO.Directory]::Exists($old)){
                    if([IO.Directory]::Exists($Catalogo)){throw 'Duas pastas de catálogo foram encontradas após a interrupção. Preserve as duas e consulte o guia.'}
                    [IO.Directory]::Move($old,$Catalogo)
                }
            }elseif(![IO.File]::Exists((Join-Path $Catalogo 'perfis.sqlite'))){
                throw 'Recuperação interrompida. O catálogo anterior e a preparação foram preservados.'
            }
            [IO.File]::Delete($marker)
        }
        if($Mode -eq 'Backup'){
            if([IO.File]::Exists($path)){throw 'Já existe uma cópia com esse nome. Escolha outro nome.'}
            $temp=$path+'.'+[guid]::NewGuid().ToString('N')+'.parcial'
            [CatalogueArchive]::Create($Catalogo,$temp)
            $n=[CatalogueArchive]::Read($temp,$nullString)
            [IO.File]::Move($temp,$path)
            return "Backup concluído e verificado. $n entradas. Arquivo: $path"
        }
        if(!$ConfirmarRestauracao){throw 'Confirme a restauração do catálogo inteiro.'}
        $checker=Join-Path $PSScriptRoot 'verificar-catalogo.cjs'
        if(!$electron -or ![IO.File]::Exists($checker)){
            throw 'O verificador de catálogos não está instalado. Reinstale o Studio antes de restaurar. Nenhum catálogo foi substituído.'
        }
        if([IO.Directory]::Exists($Catalogo) -and
           [IO.Directory]::GetFileSystemEntries($Catalogo).Length -gt 0 -and
           ![IO.File]::Exists((Join-Path $Catalogo 'perfis.sqlite'))){
            throw 'A pasta escolhida contém arquivos e não tem um banco de perfis. Preserve essa pasta e restaure em uma pasta nova.'
        }
        [void][CatalogueArchive]::Read($path,$nullString)
        $token=[guid]::NewGuid().ToString('N')
        $stage=$Catalogo+'.preparacao-'+$token
        $old=$Catalogo+'.anterior-'+$token
        # Only the new staging folder receives this ACL. The prior catalogue retains its permissions.
        $rights=New-Object Security.AccessControl.DirectorySecurity
        $rights.SetAccessRuleProtection($true,$false)
        $user=[Security.Principal.WindowsIdentity]::GetCurrent().User
        foreach($sid in @($user.Value,'S-1-5-18','S-1-5-32-544') | Select-Object -Unique){
            $principal=New-Object Security.Principal.SecurityIdentifier($sid)
            $rule=New-Object Security.AccessControl.FileSystemAccessRule($principal,'FullControl','ContainerInherit,ObjectInherit','None','Allow')
            $rights.AddAccessRule($rule)
        }
        [void][IO.Directory]::CreateDirectory($stage,$rights)
        $n=[CatalogueArchive]::Read($path,$stage)
        # Open SQLite only in staging. Leave the running catalogue and encrypted secrets opaque.
        $previousMode=$env:ELECTRON_RUN_AS_NODE
        try {
            $env:ELECTRON_RUN_AS_NODE='1'
            & $electron $checker $stage | Out-Null
            if($LASTEXITCODE -ne 0){throw 'O banco preparado não passou na verificação de integridade.'}
        } finally { $env:ELECTRON_RUN_AS_NODE=$previousMode }
        $journal=$marker+'.'+$token
        [IO.File]::WriteAllText($journal,$token)
        [IO.File]::Move($journal,$marker)
        $saved=[IO.Directory]::Exists($Catalogo)
        if($saved){[IO.Directory]::Move($Catalogo,$old)}
        try{[IO.Directory]::Move($stage,$Catalogo)}
        catch{
            if($saved -and ![IO.Directory]::Exists($Catalogo)){[IO.Directory]::Move($old,$Catalogo)}
            throw
        }
        [IO.File]::Delete($marker)
        $message="Catálogo restaurado. $n entradas verificadas. Abra a central pelo atalho."
        if($saved){$message+=" O catálogo anterior está em $old."}
        return $message
    } finally {$lease.Dispose()}
}
# PowerShell 5 normally converts $null to an empty string at a .NET string boundary.
$nullString=[System.Management.Automation.Language.NullString]::Value
if($Acao -ne 'Janela'){Invoke-CatalogueOperation $Acao $Arquivo;return}
Add-Type -AssemblyName System.Windows.Forms
[Windows.Forms.Application]::EnableVisualStyles()
$form=New-Object Windows.Forms.Form
$form.Text='Meu Navegador · Backup e recuperação'
$form.ClientSize=New-Object Drawing.Size(570,240)
$form.StartPosition='CenterScreen'
# WScript may start PowerShell with its first window hidden. Publish the actual
# dialog after Windows has consumed that initial show state.
$form.Add_Shown({
    $form.BeginInvoke([Action]{
        $form.ShowInTaskbar=$true
        $form.WindowState='Normal'
        $form.Activate()
    })
})
$script:working=$false
$form.Add_FormClosing({param($sender,$argsEvent) if($script:working){$argsEvent.Cancel=$true}})
$label=New-Object Windows.Forms.Label
$label.SetBounds(18,16,530,90)
$label.Text="Feche a central e seus perfis antes de copiar ou restaurar. A cópia inclui o catálogo inteiro e as sessões dos perfis. Guarde o arquivo em outra unidade para proteção contra perda do disco. A recuperação exige este PC e esta conta do Windows."
$form.Controls.Add($label)
$status=New-Object Windows.Forms.Label
$status.SetBounds(18,161,530,75)
$status.Text="Catálogo: $Catalogo"
$form.Controls.Add($status)
function Invoke-DialogAction($mode){
    if($mode -eq 'Backup'){
        $pick=New-Object Windows.Forms.SaveFileDialog
        $pick.FileName='Meu Navegador '+(Get-Date -Format 'yyyy-MM-dd HH-mm-ss')+'.mnb'
    }else{$pick=New-Object Windows.Forms.OpenFileDialog}
    try {
        $pick.Filter='Backup do Meu Navegador (*.mnb)|*.mnb'
        if($pick.ShowDialog($form) -ne 'OK'){return}
        $script:ConfirmarRestauracao=$false
        if($mode -eq 'Restaurar'){
            if([Windows.Forms.MessageBox]::Show($form,'Restaurar todos os perfis desta cópia? O catálogo atual será guardado em uma pasta separada.','Confirmar recuperação','YesNo','Question','Button2') -ne 'Yes'){return}
            $script:ConfirmarRestauracao=$true
        }
        $form.UseWaitCursor=$true
        $script:working=$true
        foreach($control in $form.Controls){if($control -is [Windows.Forms.Button]){$control.Enabled=$false}}
        $status.Text='Verificando os dados. Aguarde a confirmação antes de fechar.'
        $form.Refresh()
        $job=Start-Job -ArgumentList $toolScript,$mode,$Catalogo,$pick.FileName,([bool]$ConfirmarRestauracao) -ScriptBlock {
            param($scriptFile,$action,$catalog,$file,$confirmed)
            & $scriptFile -Acao $action -Catalogo $catalog -Arquivo $file -ConfirmarRestauracao:$confirmed
        }
        try{
            while($job.State -in @('NotStarted','Running')){
                [Windows.Forms.Application]::DoEvents()
                Start-Sleep -Milliseconds 100
            }
            $result=Receive-Job $job -ErrorAction Stop
            if($job.State -ne 'Completed'){throw 'Operação interrompida. A cópia anterior foi preservada.'}
        }finally{Remove-Job $job}
        $status.Text='Concluído.'
        [void][Windows.Forms.MessageBox]::Show($form,($result -join [Environment]::NewLine),'Meu Navegador')
    }catch{
        $status.Text='A operação não foi concluída.'
        [void][Windows.Forms.MessageBox]::Show($form,$_.Exception.GetBaseException().Message,'Backup e recuperação','OK','Warning')
    }finally{
        $script:working=$false
        foreach($control in $form.Controls){if($control -is [Windows.Forms.Button]){$control.Enabled=$true}}
        $form.UseWaitCursor=$false;$pick.Dispose()
    }
}
foreach($item in @(@('Criar backup','Backup',18),@('Verificar cópia','Verificar',192),@('Restaurar cópia','Restaurar',366))){
    $button=New-Object Windows.Forms.Button
    $button.Text=$item[0];$button.Tag=$item[1];$button.SetBounds($item[2],108,164,38)
    $button.Add_Click({param($sender,$eventArgs) Invoke-DialogAction $sender.Tag})
    $form.Controls.Add($button)
}
[void]$form.ShowDialog()
$form.Dispose()
