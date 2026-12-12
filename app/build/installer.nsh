; Extra page for the setup (electron-builder includes this file): when Dexco is already installed, the setup
; asks whether to repair it (install again over it; games, settings and themes are kept) or to uninstall it.
; Silent runs (/S, used by the automatic updates) never show pages, so they are not affected.

!ifndef BUILD_UNINSTALLER
!include nsDialogs.nsh
!include LogicLib.nsh

; Everything is defined inside the macro: it is expanded where the pages are declared, after MUI is loaded.
!macro customWelcomePage
LangString dexcoTitle 1033 "Dexco is already installed"
LangString dexcoTitle 1040 "Dexco è già installato"
LangString dexcoTitle 1031 "Dexco ist bereits installiert"
LangString dexcoTitle 1036 "Dexco est déjà installé"
LangString dexcoAsk 1033 "What do you want to do?"
LangString dexcoAsk 1040 "Cosa vuoi fare?"
LangString dexcoAsk 1031 "Was möchtest du tun?"
LangString dexcoAsk 1036 "Que veux-tu faire ?"
LangString dexcoRepairText 1033 "Repair: install Dexco again. Your games, settings and themes are kept."
LangString dexcoRepairText 1040 "Ripara: installa di nuovo Dexco. Giochi, impostazioni e temi restano."
LangString dexcoRepairText 1031 "Reparieren: Dexco neu installieren. Spiele, Einstellungen und Themes bleiben erhalten."
LangString dexcoRepairText 1036 "Réparer : réinstaller Dexco. Tes jeux, réglages et thèmes sont conservés."
LangString dexcoRemoveText 1033 "Uninstall Dexco from this PC"
LangString dexcoRemoveText 1040 "Disinstalla Dexco da questo PC"
LangString dexcoRemoveText 1031 "Dexco von diesem PC deinstallieren"
LangString dexcoRemoveText 1036 "Désinstaller Dexco de ce PC"

Var dexcoOld
Var dexcoRemove

Function dexcoMaintenancePage
  ReadRegStr $dexcoOld SHCTX "Software\${APP_GUID}" InstallLocation
  ${If} $dexcoOld == ""
    Abort ; not installed: skip this page
  ${EndIf}
  ${IfNot} ${FileExists} "$dexcoOld\Uninstall ${PRODUCT_FILENAME}.exe"
    Abort
  ${EndIf}
  !insertmacro MUI_HEADER_TEXT "$(dexcoTitle)" "$dexcoOld"
  nsDialogs::Create 1018
  Pop $0
  ${NSD_CreateLabel} 0 0 100% 14u "$(dexcoAsk)"
  Pop $0
  ${NSD_CreateRadioButton} 8u 22u 100% 14u "$(dexcoRepairText)"
  Pop $0
  ${NSD_Check} $0
  ${NSD_CreateRadioButton} 8u 42u 100% 14u "$(dexcoRemoveText)"
  Pop $dexcoRemove
  nsDialogs::Show
FunctionEnd

Function dexcoMaintenanceLeave
  ${NSD_GetState} $dexcoRemove $0
  ${If} $0 == ${BST_CHECKED}
    ; The uninstaller has its own window; this setup closes.
    Exec '"$dexcoOld\Uninstall ${PRODUCT_FILENAME}.exe"'
    Quit
  ${EndIf}
FunctionEnd

Page custom dexcoMaintenancePage dexcoMaintenanceLeave
!macroend
!endif
