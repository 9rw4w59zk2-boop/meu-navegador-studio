!macro customInstall
  ; On Windows a successful shell copy can still leave zero-filled files on
  ; another volume. Verify the installed payload before the first execution.
  File /oname=$PLUGINSDIR\verify-studio-payload.ps1 "${PROJECT_DIR}\installer\verify-studio-payload.ps1"
  ClearErrors
  nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\verify-studio-payload.ps1" "$PLUGINSDIR\7z-out" "$INSTDIR"'
  Pop $0
  Pop $1
  ${If} $0 != 0
    SetErrorLevel 1
    Abort "Falha na verificação dos arquivos instalados. Execute o instalador novamente."
  ${EndIf}
  ${If} $installMode != "all"
    DetailPrint "Instalando o Chromium 160.0.8176.0..."
    ClearErrors
    ExecWait '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --studio-install-engines' $0
    ${If} ${Errors}
    ${OrIf} $0 != 0
      SetErrorLevel 1
      Abort "Falha ao instalar o Chromium 160. Confira o espaço disponível e execute novamente o instalador."
    ${EndIf}
  ${EndIf}
!macroend
