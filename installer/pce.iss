; Inno Setup script for the Windows installer (built by .github/workflows/release.yml).
; Build locally on Windows:  npm ci && npm run build && node installer/stage.mjs && iscc /DAppVersion=1.0.0 installer\pce.iss
; Installs per user (no administrator rights needed), no Docker, no database server.
; Data and settings live in %APPDATA%\PriceChangeExplainerExt and are kept on uninstall.

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif

[Setup]
AppId={{6F0B7E52-3C1D-4B8E-9C55-2B7C1A9D4E31}
AppName=Price Change Explainer
AppVersion={#AppVersion}
AppPublisher=Price Change Explainer
DefaultDirName={localappdata}\Programs\PriceChangeExplainerExt
DefaultGroupName=Price Change Explainer
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=Output
OutputBaseFilename=PriceChangeExplainer-Setup-{#AppVersion}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
LicenseFile=stage\LICENSE.txt
DisableProgramGroupPage=yes
UninstallDisplayName=Price Change Explainer
CloseApplications=yes

[Files]
Source: "stage\*"; DestDir: "{app}"; Excludes: "sample_data\*"; Flags: recursesubdirs createallsubdirs ignoreversion
; the sample is read only: the app only reads it
Source: "stage\sample_data\*"; DestDir: "{app}\sample_data"; Attribs: readonly; Flags: recursesubdirs createallsubdirs ignoreversion overwritereadonly uninsremovereadonly

[Dirs]
Name: "{userappdata}\PriceChangeExplainerExt"

[Icons]
Name: "{group}\Price Change Explainer"; Filename: "{app}\node\node.exe"; Parameters: """{app}\launcher\launcher.mjs"""; WorkingDir: "{app}"; Comment: "Start the app and open it in the browser"
Name: "{group}\Price Change Explainer - Setup"; Filename: "{app}\node\node.exe"; Parameters: """{app}\launcher\launcher.mjs"" --setup"; WorkingDir: "{app}"; Comment: "Change the AI key, folders or sample mode"
Name: "{group}\Back up the database now"; Filename: "{app}\node\node.exe"; Parameters: """{app}\app\scripts\backup.mjs"""; WorkingDir: "{userappdata}\PriceChangeExplainerExt"
Name: "{group}\Open the data folder"; Filename: "{userappdata}\PriceChangeExplainerExt"
Name: "{group}\Uninstall Price Change Explainer"; Filename: "{uninstallexe}"
Name: "{userdesktop}\Price Change Explainer"; Filename: "{app}\node\node.exe"; Parameters: """{app}\launcher\launcher.mjs"""; WorkingDir: "{app}"; Tasks: desktopicon

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"

[Run]
Filename: "{app}\node\node.exe"; Parameters: """{app}\launcher\launcher.mjs"""; WorkingDir: "{app}"; Description: "Start Price Change Explainer (opens the first-run setup)"; Flags: postinstall nowait skipifsilent

[UninstallRun]
; stop a running copy of THIS app (only node.exe started from the install folder) so its files can be removed
Filename: "powershell.exe"; Parameters: "-NoProfile -Command ""Get-Process node -ErrorAction SilentlyContinue | Where-Object {{ $_.Path -like '{app}\*' }} | Stop-Process"""; Flags: runhidden; RunOnceId: "StopApp"

[Messages]
FinishedLabel=Setup has installed Price Change Explainer.%n%nYour settings and database are kept in %APPDATA%\PriceChangeExplainerExt (also after uninstalling).

[Code]
// Updating keeps the data (it is outside {app}). Uninstalling asks, default No.
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var DataDir: String;
begin
  if CurUninstallStep = usPostUninstall then
  begin
    DataDir := ExpandConstant('{userappdata}\PriceChangeExplainerExt');
    if DirExists(DataDir) and not UninstallSilent then
      if MsgBox('Also remove my data?' + #13#10#13#10 + 'This deletes the database, settings (including the AI key), backups and logs in:' + #13#10 + DataDir + #13#10#13#10 + 'Choose No to keep them (recommended if you will reinstall).',
                mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
        DelTree(DataDir, True, True, True);
  end;
end;
