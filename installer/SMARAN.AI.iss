; ============================================================================
;  SMARAN.AI — Windows Installer (Inno Setup)
;  Produces SMARAN.AI-Setup.exe: a normal double-click installer that puts the
;  app in Program Files, adds Start Menu / Desktop shortcuts, and registers a
;  clean uninstaller. No Docker, no account, no licence key.
;
;  Build:
;    1. python build_exe.py                 (creates dist\SMARAN.AI\)
;    2. "C:\Program Files (x86)\Inno Setup 6\ISCC.exe" installer\SMARAN.AI.iss
;  Output: installer\output\SMARAN.AI-Setup.exe
; ============================================================================

#define AppName        "SMARAN.AI"
#define AppVersion     "1.1.37"
#define AppPublisher   "SHASHWAT MISHRA"
#define AppExeName     "SMARAN.AI.exe"
#ifndef SourceDir
  #define SourceDir "..\dist\SMARAN.AI"
#endif

[Setup]
#ifdef SmaranAudit
AppId=SMARAN.AI.IsolatedAudit
CreateUninstallRegKey=no
UsePreviousAppDir=no
UsePreviousTasks=no
#else
AppId={{9F1C7E20-4B3D-4C55-9A67-2E1D5B8C4A11}
#endif
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher={#AppPublisher}
DefaultDirName={autopf}\{#AppName}
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
; Per-user install by default: no admin prompt, fewer AV false positives.
PrivilegesRequiredOverridesAllowed=dialog
PrivilegesRequired=lowest
OutputDir=output
OutputBaseFilename={#AppName}-Setup
SetupIconFile=..\smaran.ico
UninstallDisplayIcon={app}\{#AppExeName}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible

; The installer must not start the app itself.
;
; Inno closes an application holding files it needs to replace, and by
; default starts that application again afterwards. The [Run] entry then
; starts it a second time, so "Restart & Install" left two SMARAN.AI
; windows in the taskbar - and a third if the shortcut was clicked while
; that was happening.
;
; AppMutex names the same kernel object the app itself claims, so Inno
; recognises the running copy and can ask for it to be closed rather than
; guessing from open file handles.
#ifndef SmaranAudit
AppMutex=Global\SMARAN.AI.SingleInstance
#endif
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a &desktop shortcut"; GroupDescription: "Additional shortcuts:"

[InstallDelete]
; The built frontend names every asset after the version that produced it -
; index-v2.10.53-BREG8BZN.js and so on. [Files] overwrites what it ships and
; removes nothing, so each upgrade landed a new set of names beside the old
; ones and none of them were ever cleaned up.
;
; Measured on a machine that had been upgraded thirteen times: 1,170 files in
; that folder, of which 1,080 were dead. 42.2 MB of the 49 MB was assets no
; index.html had referenced since 2.10.7. It grows with every release.
;
; Deleting the folder is safe because [Files] repopulates it completely in the
; same run; nothing the user owns lives here.
Type: filesandordirs; Name: "{app}\_internal\frontend_dist\assets"

[Files]
; The whole PyInstaller folder build: the EXE plus its _internal payload.
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
#ifndef SmaranAudit
Name: "{group}\{#AppName}"; Filename: "{app}\{#AppExeName}"
Name: "{group}\Uninstall {#AppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExeName}"; Tasks: desktopicon
#endif

[Run]
Filename: "{app}\{#AppExeName}"; Description: "Launch {#AppName} now"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
; Remove only caches the app generates inside its own folder; user data in
; %LOCALAPPDATA%\SMARAN.AI is deliberately preserved across uninstalls.
Type: filesandordirs; Name: "{app}\__pycache__"
