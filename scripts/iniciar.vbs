Option Explicit
Dim fs, shell, root, engine, command, status, args, i, logPath, logFile
Set fs = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
root = fs.GetParentFolderName(fs.GetParentFolderName(WScript.ScriptFullName))
engine = root & "\node_modules\electron\dist\electron.exe"
logPath = shell.ExpandEnvironmentStrings("%TEMP%") & "\meu-navegador-inicializacao.log"
Sub Fail(reason)
  On Error Resume Next
  Set logFile = fs.OpenTextFile(logPath, 8, True)
  logFile.WriteLine Now & " " & reason
  logFile.Close
  MsgBox reason & vbCrLf & "Log: " & logPath, 16, "Meu Navegador"
  WScript.Quit 1
End Sub
If Not fs.FileExists(engine) Then Fail "O Electron instalado nao foi encontrado."
If Not fs.FileExists(root & "\dist\main.cjs") Then Fail "Falta a compilacao do gerenciador."
shell.CurrentDirectory = root
command = Chr(34) & engine & Chr(34) & " ."
Set args = WScript.Arguments
If args.Count > 0 Then
  If args.Count <> 2 Then Fail "Argumentos de teste invalidos."
  If Left(args(0), 16) <> "--user-data-dir=" Or args(1) <> "--remote-debugging-port=0" Then Fail "Argumentos de teste invalidos."
  Dim qaFolder, tempFolder
  qaFolder = fs.GetAbsolutePathName(Mid(args(0), 17))
  tempFolder = fs.GetAbsolutePathName(shell.ExpandEnvironmentStrings("%TEMP%"))
  If Not fs.FolderExists(qaFolder) Then Fail "Pasta temporaria ausente."
  If LCase(fs.GetFolder(fs.GetParentFolderName(qaFolder)).ShortPath) <> LCase(fs.GetFolder(tempFolder).ShortPath) Or LCase(Left(fs.GetFileName(qaFolder), 15)) <> "central-atalho-" Then
    Fail "O teste exige uma pasta temporaria isolada."
  End If
  command = command & " " & Chr(34) & "--user-data-dir=" & qaFolder & Chr(34) & " --remote-debugging-port=0"
End If
On Error Resume Next
status = shell.Run(command, 1, True)
If Err.Number <> 0 Then Fail "O Windows nao conseguiu iniciar o Electron."
If status <> 0 Then Fail "O gerenciador encerrou com codigo " & status & ". Consulte tambem eventos.jsonl no diretorio de dados."
