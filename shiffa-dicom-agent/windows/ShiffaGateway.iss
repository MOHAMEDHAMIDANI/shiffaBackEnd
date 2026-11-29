; Shiffa Gateway — Windows installer (Inno Setup 6).
; Build with build.ps1 (downloads Node, Orthanc and WinSW into .\stage, then runs ISCC).
;
; Installs, without Docker:
;   - the image server (Orthanc + worklist plugin)       -> service "ShiffaOrthanc"
;   - the Shiffa agent (portable Node.js)                -> service "ShiffaAgent"
;   - Start menu "Shiffa Gateway" + shiffa-gateway:// link -> status page http://127.0.0.1:47820/
;   - firewall rule for the devices (DICOM, TCP 4242)
; Pairing: Shiffa > Imaging > Gateway > "Connect this computer" (one click, no code to type).

#ifndef AppVersion
  #define AppVersion "2.1.0"
#endif
#ifndef ApiUrl
  #define ApiUrl "https://api.shiffa.online"
#endif

[Setup]
AppId={{6C4B8E2A-5D2F-4D5E-9A61-3B1D7E9C0F21}
AppName=Shiffa Gateway
AppVersion={#AppVersion}
AppPublisher=Shiffa
AppPublisherURL=https://shiffa.online
DefaultDirName={autopf}\Shiffa Gateway
DefaultGroupName=Shiffa Gateway
DisableProgramGroupPage=yes
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=dist
OutputBaseFilename=ShiffaGatewaySetup
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
CloseApplications=no
UninstallDisplayName=Shiffa Gateway
; Shiffa logo for the installer, the uninstall entry and the shortcuts (not the browser's icon)
SetupIconFile=shiffa.ico
UninstallDisplayIcon={app}\shiffa.ico
SetupLogging=yes

[Languages]
Name: "fr"; MessagesFile: "compiler:Languages\French.isl"
Name: "en"; MessagesFile: "compiler:Default.isl"

[Dirs]
Name: "{commonappdata}\Shiffa Gateway"
Name: "{commonappdata}\Shiffa Gateway\orthanc\db"
Name: "{commonappdata}\Shiffa Gateway\orthanc\worklists"
Name: "{commonappdata}\Shiffa Gateway\agent"
Name: "{commonappdata}\Shiffa Gateway\logs"

[Files]
Source: "stage\node\*"; DestDir: "{app}\node"; Flags: ignoreversion recursesubdirs
Source: "stage\orthanc\*"; DestDir: "{app}\orthanc"; Flags: ignoreversion recursesubdirs
Source: "stage\agent\*"; DestDir: "{app}\agent"; Flags: ignoreversion recursesubdirs; Excludes: ".env,data\*,queue.db,config.json"
Source: "stage\services\*"; DestDir: "{app}\services"; Flags: ignoreversion
Source: "orthanc.template.json"; DestDir: "{app}\orthanc"; Flags: ignoreversion
Source: "shiffa.ico"; DestDir: "{app}"; Flags: ignoreversion

[INI]
Filename: "{group}\Shiffa Gateway.url"; Section: "InternetShortcut"; Key: "URL"; String: "http://127.0.0.1:47820/"
Filename: "{group}\Shiffa Gateway.url"; Section: "InternetShortcut"; Key: "IconFile"; String: "{app}\shiffa.ico"
Filename: "{group}\Shiffa Gateway.url"; Section: "InternetShortcut"; Key: "IconIndex"; String: "0"
Filename: "{autodesktop}\Shiffa Gateway.url"; Section: "InternetShortcut"; Key: "URL"; String: "http://127.0.0.1:47820/"; Tasks: desktopicon
Filename: "{autodesktop}\Shiffa Gateway.url"; Section: "InternetShortcut"; Key: "IconFile"; String: "{app}\shiffa.ico"; Tasks: desktopicon
Filename: "{autodesktop}\Shiffa Gateway.url"; Section: "InternetShortcut"; Key: "IconIndex"; String: "0"; Tasks: desktopicon

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Registry]
; shiffa-gateway:// opens the status page (Shiffa links to it, like a game launcher)
Root: HKCR; Subkey: "shiffa-gateway"; ValueType: string; ValueName: ""; ValueData: "URL:Shiffa Gateway"; Flags: uninsdeletekey
Root: HKCR; Subkey: "shiffa-gateway"; ValueType: string; ValueName: "URL Protocol"; ValueData: ""
Root: HKCR; Subkey: "shiffa-gateway\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\shiffa.ico"
Root: HKCR; Subkey: "shiffa-gateway\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{win}\explorer.exe"" ""http://127.0.0.1:47820/"""

[Run]
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""Shiffa Gateway DICOM"""; Flags: runhidden waituntilterminated
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall add rule name=""Shiffa Gateway DICOM"" dir=in action=allow protocol=TCP localport=4242"; Flags: runhidden waituntilterminated
Filename: "{app}\services\ShiffaOrthanc.exe"; Parameters: "install"; Flags: runhidden waituntilterminated; StatusMsg: "Image server..."
Filename: "{app}\services\ShiffaAgent.exe"; Parameters: "install"; Flags: runhidden waituntilterminated; StatusMsg: "Shiffa agent..."
Filename: "{app}\services\ShiffaOrthanc.exe"; Parameters: "start"; Flags: runhidden waituntilterminated
Filename: "{app}\services\ShiffaAgent.exe"; Parameters: "start"; Flags: runhidden waituntilterminated
Filename: "http://127.0.0.1:47820/"; Description: "Open Shiffa Gateway"; Flags: postinstall shellexec nowait skipifsilent

[UninstallRun]
Filename: "{app}\services\ShiffaAgent.exe"; Parameters: "stop"; Flags: runhidden waituntilterminated; RunOnceId: "StopAgent"
Filename: "{app}\services\ShiffaAgent.exe"; Parameters: "uninstall"; Flags: runhidden waituntilterminated; RunOnceId: "UninstAgent"
Filename: "{app}\services\ShiffaOrthanc.exe"; Parameters: "stop"; Flags: runhidden waituntilterminated; RunOnceId: "StopOrthanc"
Filename: "{app}\services\ShiffaOrthanc.exe"; Parameters: "uninstall"; Flags: runhidden waituntilterminated; RunOnceId: "UninstOrthanc"
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""Shiffa Gateway DICOM"""; Flags: runhidden waituntilterminated; RunOnceId: "Firewall"

[Code]
// Updates: stop the services before files are replaced (they are re-started by [Run]).
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
begin
  if FileExists(ExpandConstant('{app}\services\ShiffaAgent.exe')) then begin
    Exec(ExpandConstant('{app}\services\ShiffaAgent.exe'), 'stop', '', SW_HIDE, ewWaitUntilTerminated, Code);
    Exec(ExpandConstant('{app}\services\ShiffaAgent.exe'), 'uninstall', '', SW_HIDE, ewWaitUntilTerminated, Code);
  end;
  if FileExists(ExpandConstant('{app}\services\ShiffaOrthanc.exe')) then begin
    Exec(ExpandConstant('{app}\services\ShiffaOrthanc.exe'), 'stop', '', SW_HIDE, ewWaitUntilTerminated, Code);
    Exec(ExpandConstant('{app}\services\ShiffaOrthanc.exe'), 'uninstall', '', SW_HIDE, ewWaitUntilTerminated, Code);
  end;
  Result := '';
end;

function RandomPassword(Len: Integer): String;
var
  Chars: String;
  I: Integer;
begin
  Chars := 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  Result := '';
  for I := 1 to Len do
    Result := Result + Chars[Random(Length(Chars)) + 1];
end;

function Slashes(S: String): String;
begin
  Result := S;
  StringChangeEx(Result, '\', '/', True);
end;

// Reads ORTHANC_PASS from an existing agent .env (updates keep the same password).
function ExistingPassword(EnvFile: String): String;
var
  Lines: TArrayOfString;
  I: Integer;
begin
  Result := '';
  if LoadStringsFromFile(EnvFile, Lines) then
    for I := 0 to GetArrayLength(Lines) - 1 do
      if Pos('ORTHANC_PASS=', Lines[I]) = 1 then
        Result := Copy(Lines[I], 14, Length(Lines[I]));
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  EnvFile, Pass, Data, Tpl, Text: String;
  Json: AnsiString;
begin
  if CurStep <> ssPostInstall then Exit;
  EnvFile := ExpandConstant('{app}\agent\.env');
  Data := ExpandConstant('{commonappdata}\Shiffa Gateway');
  Pass := ExistingPassword(EnvFile);
  if Pass = '' then Pass := RandomPassword(32);

  // Orthanc configuration (rewritten on every install/update from the template)
  Tpl := ExpandConstant('{app}\orthanc\orthanc.template.json');
  if LoadStringFromFile(Tpl, Json) then begin
    Text := String(Json);
    StringChangeEx(Text, '{{DATA}}', Slashes(Data), True);
    StringChangeEx(Text, '{{APP}}', Slashes(ExpandConstant('{app}')), True);
    StringChangeEx(Text, '{{PASS}}', Pass, True);
    SaveStringToFile(ExpandConstant('{app}\orthanc\orthanc.json'), AnsiString(Text), False);
  end;

  // Agent settings (credentials obtained at pairing live in DATA_DIR\config.json)
  SaveStringToFile(EnvFile,
    'SHIFFA_API_URL={#ApiUrl}' + #13#10 +
    'ORTHANC_URL=http://127.0.0.1:8042' + #13#10 +
    'ORTHANC_USER=shiffa' + #13#10 +
    'ORTHANC_PASS=' + Pass + #13#10 +
    'DATA_DIR=' + Data + '\agent' + #13#10 +
    'DICOM_PORT=4242' + #13#10 +
    'LOCAL_APP_PORT=47820' + #13#10, False);
end;
