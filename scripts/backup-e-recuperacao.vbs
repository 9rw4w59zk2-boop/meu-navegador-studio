Option Explicit
Dim fs, shell, tool, command, catalog
Set fs = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
tool = fs.BuildPath(fs.GetParentFolderName(WScript.ScriptFullName), "recuperar-perfis.ps1")
command = "powershell.exe -NoProfile -WindowStyle Hidden -STA -ExecutionPolicy Bypass -File " & Chr(34) & tool & Chr(34)
If WScript.Arguments.Count > 1 Then WScript.Quit 1
If WScript.Arguments.Count = 1 Then
    catalog = WScript.Arguments(0)
    If InStr(catalog, Chr(34)) > 0 Or Len(catalog) = 0 Then WScript.Quit 1
    command = command & " -Catalogo " & Chr(34) & catalog & Chr(34)
End If
shell.Run command, 1, False
