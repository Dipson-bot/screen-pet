; Screen-pet's installer for Windows: for this user only, no admin rights.
;   makensis -DVERSION=0.2.0 -DEXE=dist\Screen-pet.exe -DOUT=dist\Screen-pet-Setup.exe installer.nsi
; It takes the place of version 0.1 (same folder, same looks). /S = without a window
Unicode true
!include LogicLib.nsh
!define NAME "Screen-pet"
!define FILE "Screen-pet.exe"
!define UNINST "Software\Microsoft\Windows\CurrentVersion\Uninstall\${NAME}"
!define RUN "Software\Microsoft\Windows\CurrentVersion\Run"
!define OLD "Uninstall Screen-pet.exe"
Name "${NAME}"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\screen-pet"
RequestExecutionLevel user
SetCompressor /SOLID lzma
Icon "icons\icon.ico"
UninstallIcon "icons\icon.ico"
AutoCloseWindow true
ShowInstDetails nevershow
VIProductVersion "${VERSION}.0"
VIAddVersionKey ProductName "${NAME}"
VIAddVersionKey FileDescription "${NAME} Setup"
VIAddVersionKey FileVersion "${VERSION}"
VIAddVersionKey ProductVersion "${VERSION}"
VIAddVersionKey LegalCopyright "MIT License"
Page instfiles
UninstPage uninstConfirm
UninstPage instfiles
Var Auto

Section
  nsExec::Exec 'taskkill /F /T /IM "${FILE}"'
  Pop $0
  Sleep 500
  ; version 0.1: its own uninstaller takes it away (the looks stay), started with Windows as before
  ReadRegStr $Auto HKCU "${RUN}" "electron.app.Screen-pet"
  DeleteRegValue HKCU "${RUN}" "electron.app.Screen-pet"
  ${If} ${FileExists} "$INSTDIR\${OLD}"
    ExecWait '"$INSTDIR\${OLD}" /S _?=$INSTDIR'
    Delete "$INSTDIR\${OLD}"
    ; what it may have left, by name
    RMDir /r "$INSTDIR\resources"
    RMDir /r "$INSTDIR\locales"
    Delete "$INSTDIR\*.dll"
    Delete "$INSTDIR\*.pak"
    Delete "$INSTDIR\*.bin"
    Delete "$INSTDIR\icudtl.dat"
    Delete "$INSTDIR\vk_swiftshader_icd.json"
    Delete "$INSTDIR\LICENSE*"
  ${EndIf}
  SetOutPath "$INSTDIR"
  SetOverwrite try
  ClearErrors
  File "/oname=${FILE}" "${EXE}"
  File "icons\icon.ico"
  ${If} ${Errors}
    MessageBox MB_OK|MB_ICONSTOP "The files couldn't be written. Close ${NAME} and try again." /SD IDOK
    SetErrorLevel 2
    Quit
  ${EndIf}
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortCut "$SMPROGRAMS\${NAME}.lnk" "$INSTDIR\${FILE}" "" "$INSTDIR\icon.ico"
  CreateShortCut "$DESKTOP\${NAME}.lnk" "$INSTDIR\${FILE}" "" "$INSTDIR\icon.ico"
  ${If} $Auto != ""
    WriteRegStr HKCU "${RUN}" "${NAME}" '"$INSTDIR\${FILE}"'
  ${EndIf}
  WriteRegStr HKCU "${UNINST}" "DisplayName" "${NAME}"
  WriteRegStr HKCU "${UNINST}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINST}" "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "${UNINST}" "Publisher" "Dipson-bot"
  WriteRegStr HKCU "${UNINST}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${UNINST}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNINST}" "EstimatedSize" 3500
  WriteRegDWORD HKCU "${UNINST}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST}" "NoRepair" 1
  Exec '"$INSTDIR\${FILE}"'
SectionEnd

; the looks stay
Section Uninstall
  nsExec::Exec 'taskkill /F /T /IM "${FILE}"'
  Pop $0
  Sleep 400
  Delete "$INSTDIR\${FILE}"
  Delete "$INSTDIR\icon.ico"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\${NAME}.lnk"
  Delete "$DESKTOP\${NAME}.lnk"
  DeleteRegValue HKCU "${RUN}" "${NAME}"
  DeleteRegKey HKCU "${UNINST}"
SectionEnd
