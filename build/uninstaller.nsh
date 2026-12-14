; Custom NSIS uninstall hook — runs when the user uninstalls Trade Helper.
; Offers to delete the user data directory (trade journal + settings).

!macro customUnInstall
  ; $APPDATA on Windows = C:\Users\<user>\AppData\Roaming
  ; Electron stores userData at $APPDATA\<productName>
  StrCpy $0 "$APPDATA\Trade Helper"

  ${ifNot} ${isUpdated}
    ; Only ask on a real uninstall, not on an upgrade
    MessageBox MB_YESNO|MB_ICONQUESTION \
      "Do you want to delete your Trade Helper data?$\r$\n$\r$\nThis includes your trade journal and settings.$\r$\n$\r$\nLocation: $0" \
      IDYES deleteData IDNO skipDelete

    deleteData:
      RMDir /r "$0"

    skipDelete:
  ${endIf}
!macroend
