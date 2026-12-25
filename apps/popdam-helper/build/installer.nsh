# Windows installer rules for the Helper. electron-builder includes this file by itself.
#
# electron-builder's own "is the app running?" check never worked here: it runs
# %SYSTEMROOT%\System32\cmd.exe, nsExec does not expand that, and the error was
# read as "not running". Updates then failed whenever the Helper took more than a
# few seconds to close, and left it closed behind a hidden message box.

!include WordFunc.nsh

!define HELPER_CLOSE_WAIT_S 20
!define HELPER_KILL_WAIT_S 60
# First version that understands --update-failed.
!define HELPER_RETRY_VERSION "1.4.30"

# Every Helper process runs from this one file, and Windows refuses to open a
# running program for writing. So this needs no process list.
!macro helperFileBusy RESULT
  StrCpy ${RESULT} 0
  ${if} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    ClearErrors
    FileOpen ${RESULT} "$INSTDIR\${APP_EXECUTABLE_FILENAME}" a
    ${if} ${Errors}
      StrCpy ${RESULT} 1
      ClearErrors
    ${else}
      FileClose ${RESULT}
      StrCpy ${RESULT} 0
    ${endIf}
  ${endIf}
!macroend

# Leaves 1 in RESULT if the file is still busy after SECONDS.
!macro helperWaitClosed SECONDS RESULT
  StrCpy $R3 0
  ${do}
    !insertmacro helperFileBusy ${RESULT}
    ${if} ${RESULT} == 0
    ${orIf} $R3 >= ${SECONDS}
      ${exitDo}
    ${endIf}
    Sleep 1000
    IntOp $R3 $R3 + 1
  ${loop}
!macroend

# Used by the installer and the uninstaller.
!macro customCheckAppRunning
  ${if} ${isUpdated}
    # The Helper started this update and is already closing.
    !insertmacro helperWaitClosed ${HELPER_CLOSE_WAIT_S} $R2
  ${else}
    !insertmacro helperFileBusy $R2
    ${if} $R2 == 1
      MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "$(appRunning)" /SD IDOK IDOK +2
      Quit
    ${endIf}
  ${endIf}

  ${doWhile} $R2 == 1
    DetailPrint `Closing running "${PRODUCT_NAME}"...`
    nsExec::Exec /TIMEOUT=10000 `"$SYSDIR\taskkill.exe" /F /IM "${APP_EXECUTABLE_FILENAME}"`
    Pop $R3
    !insertmacro helperWaitClosed ${HELPER_KILL_WAIT_S} $R2
    ${if} $R2 == 1
      # Silent: go on. If a file really is stuck, customUnInstallCheck reopens the Helper.
      ${if} ${Silent}
        ${exitDo}
      ${endIf}
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(appCannotBeClosed)" IDRETRY +2
      Quit
    ${endIf}
  ${loop}
!macroend

# An update that failed under an older installer left a message box open. It blocks
# every later update, so answer it. A working silent installer has no window.
!macro preInit
  ${if} ${Silent}
  ${andIf} ${isUpdated}
    StrCpy $R3 0
    ${do}
      FindWindow $R2 "#32770" "$(^SetupCaption)"
      ${if} $R2 == 0
      ${orIf} $R3 >= 10
        ${exitDo}
      ${endIf}
      SendMessage $R2 ${WM_CLOSE} 0 0 /TIMEOUT=2000
      Sleep 500
      IntOp $R3 $R3 + 1
    ${loop}
  ${endIf}
!macroend

# Runs after the old version's uninstaller; $R0 is its exit code. On a failure it
# has already put the old files back.
!macro customUnInstallCheck
  ${ifNot} ${Errors}
  ${andIf} $R0 != 0
    ${if} ${Silent}
      ${if} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
        # Older Helpers would start the same update again at once, forever. Keep
        # them open and working, without updates until they are next started.
        StrCpy $R2 ""
        ReadRegStr $R1 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" DisplayVersion
        ${VersionCompare} "$R1" "${HELPER_RETRY_VERSION}" $R3
        ${if} $R3 == 2
          StrCpy $R2 ` --host-resolver-rules="MAP github.com ~NOTFOUND"`
        ${endIf}
        Exec `"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --update-failed$R2`
        SetErrorLevel 2
        Quit
      ${endIf}
    ${else}
      MessageBox MB_OK|MB_ICONEXCLAMATION "$(uninstallFailed): $R0"
      SetErrorLevel 2
      Quit
    ${endIf}
  ${endIf}
!macroend
