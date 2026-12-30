; Installer für Windows. Wird von scripts/bauen.mjs mit makensis übersetzt.
; Installiert nur für den angemeldeten Benutzer, also ohne Administratorrechte.
; Für spätere Updates: „/S“ installiert still, „--force-run“ startet LabDraw danach.
Unicode true
ManifestDPIAware true
!include "MUI2.nsh"
!include "x64.nsh"
!include "WinVer.nsh"
!include "FileFunc.nsh"
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\LabDraw"
!define PROGID "LabDraw.Zeichnung"

Name "LabDraw"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\LabDraw"
RequestExecutionLevel user
SetCompressor /SOLID lzma
BrandingText "LabDraw ${VERSION} Beta"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "LabDraw"
VIAddVersionKey "FileDescription" "LabDraw Installation"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "© 2026 Siedestein, MIT-Lizenz"

!define MUI_ICON "${ICO}"
!define MUI_UNICON "${ICO}"
!define MUI_FINISHPAGE_RUN "$INSTDIR\LabDraw.exe"
!define MUI_FINISHPAGE_SHOWREADME
!define MUI_FINISHPAGE_SHOWREADME_TEXT "$(DESKTOP)"
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION DesktopLink
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "German"
!insertmacro MUI_LANGUAGE "English"
LangString DESKTOP ${LANG_GERMAN} "Verknüpfung auf dem Desktop anlegen"
LangString DESKTOP ${LANG_ENGLISH} "Create a desktop shortcut"
LangString NEEDWIN ${LANG_GERMAN} "LabDraw braucht Windows 10 oder neuer in der 64-Bit-Version."
LangString NEEDWIN ${LANG_ENGLISH} "LabDraw needs the 64-bit version of Windows 10 or later."
LangString RUNNING ${LANG_GERMAN} "LabDraw ist noch geöffnet. Bitte beende LabDraw und klicke auf „Wiederholen“."
LangString RUNNING ${LANG_ENGLISH} "LabDraw is still open. Please quit LabDraw and click Retry."
LangString DOCTYPE ${LANG_GERMAN} "LabDraw-Zeichnung"
LangString DOCTYPE ${LANG_ENGLISH} "LabDraw drawing"

Function .onInit
  ${IfNot} ${RunningX64}
  ${OrIfNot} ${AtLeastWin10}
    MessageBox MB_ICONSTOP "$(NEEDWIN)" /SD IDOK
    Abort
  ${EndIf}
FunctionEnd

; Wartet bis zu 10 Sekunden, bis LabDraw beendet ist, und fragt dann nach.
!macro WaitClosed UN
Function ${UN}WaitClosed
  StrCpy $1 0
  again:
  IfFileExists "$INSTDIR\LabDraw.exe" 0 done
  ClearErrors
  FileOpen $0 "$INSTDIR\LabDraw.exe" a
  IfErrors busy
  FileClose $0
  Goto done
  busy:
  IntOp $1 $1 + 1
  Sleep 500
  IntCmp $1 20 0 again
  MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(RUNNING)" /SD IDCANCEL IDRETRY again
  Abort
  done:
FunctionEnd
!macroend
!insertmacro WaitClosed ""
!insertmacro WaitClosed "un."

Section
  Call WaitClosed
  RMDir /r "$INSTDIR"
  SetOutPath "$INSTDIR"
  File /r "${SRC}/*"
  WriteUninstaller "$INSTDIR\LabDraw entfernen.exe"
  CreateShortcut "$SMPROGRAMS\LabDraw.lnk" "$INSTDIR\LabDraw.exe"

  WriteRegStr HKCU "Software\Classes\.labdraw" "" "${PROGID}"
  WriteRegStr HKCU "Software\Classes\.labdraw" "Content Type" "application/x-labdraw"
  WriteRegStr HKCU "Software\Classes\${PROGID}" "" "$(DOCTYPE)"
  WriteRegStr HKCU "Software\Classes\${PROGID}\DefaultIcon" "" "$INSTDIR\LabDraw.exe,0"
  WriteRegStr HKCU "Software\Classes\${PROGID}\shell\open\command" "" '"$INSTDIR\LabDraw.exe" "%1"'
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'

  WriteRegStr HKCU "${UNKEY}" "DisplayName" "LabDraw"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\LabDraw.exe"
  WriteRegStr HKCU "${UNKEY}" "Publisher" "Siedestein"
  WriteRegStr HKCU "${UNKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\LabDraw entfernen.exe"'
  WriteRegStr HKCU "${UNKEY}" "QuietUninstallString" '"$INSTDIR\LabDraw entfernen.exe" /S'
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKCU "${UNKEY}" "EstimatedSize" $0

  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "--force-run" $1
  IfErrors +2
  Exec '"$INSTDIR\LabDraw.exe"'
SectionEnd

Function DesktopLink
  CreateShortcut "$DESKTOP\LabDraw.lnk" "$INSTDIR\LabDraw.exe"
FunctionEnd

; Entfernt nur das Programm. Zeichnungen, Versionsverlauf und Einstellungen bleiben.
Section "Uninstall"
  IfFileExists "$INSTDIR\LabDraw.exe" +2
  Abort
  Call un.WaitClosed
  Delete "$SMPROGRAMS\LabDraw.lnk"
  Delete "$DESKTOP\LabDraw.lnk"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${UNKEY}"
  DeleteRegKey HKCU "Software\Classes\${PROGID}"
  ReadRegStr $0 HKCU "Software\Classes\.labdraw" ""
  StrCmp $0 "${PROGID}" 0 +2
  DeleteRegKey HKCU "Software\Classes\.labdraw"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd
