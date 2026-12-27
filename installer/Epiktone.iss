; Epiktone Windows installer (Inno Setup 6.3 or newer).
; Normally compiled by scripts/package.ps1:
;   ISCC.exe /DAppVersion=0.1.0 /DSourceDir=<...\Epiktone_artefacts\Release> /DOutputDir=<...\release> installer\Epiktone.iss
; Binaries are never committed; SourceDir points at the CMake build output.

#ifndef AppVersion
  #define AppVersion "0.1.0"
#endif
#ifndef SourceDir
  #define SourceDir "..\engine\build-pkg\Epiktone_artefacts\Release"
#endif
#ifndef OutputDir
  #define OutputDir "..\release"
#endif
#ifndef RepoDir
  #define RepoDir ".."
#endif

#define AppName "Epiktone"
#define StandaloneDir SourceDir + "\Standalone"
#define Vst3Bundle SourceDir + "\VST3\Epiktone.vst3"
#define Vst3Dir "{commoncf64}\VST3\Epiktone.vst3"

[Setup]
; Fixed AppId: never change it, upgrades and uninstall rely on it.
AppId={{B6B30D81-D9F9-4FE5-8E81-4BFB9E3E183A}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher=Epiktone
DefaultDirName={autopf}\{#AppName}
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=admin
MinVersion=10.0
OutputDir={#OutputDir}
OutputBaseFilename=Epiktone-{#AppVersion}-win64-setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
LicenseFile={#RepoDir}\LICENSE
SetupIconFile=Epiktone.ico
UninstallDisplayIcon={app}\Epiktone.exe
UninstallDisplayName={#AppName} {#AppVersion}
CloseApplications=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "turkish"; MessagesFile: "compiler:Languages\Turkish.isl"

[CustomMessages]
turkish.PluginInUse=Epiktone VST3 eklentisi şu anda kullanımda:%n%1%n%nProjenizi kaydedip DAW programınızı kapatın, sonra yeniden deneyin. Hiçbir dosya değiştirilmedi.
english.PluginInUse=The Epiktone VST3 plugin is in use:%n%1%n%nSave your project and close your DAW, then try again. No files were changed.
turkish.TypeCustom=Özel
english.TypeCustom=Custom
turkish.ComponentVst3=Epiktone VST3 eklentisi (Common Files\VST3)
english.ComponentVst3=Epiktone VST3 plugin (Common Files\VST3)
turkish.WebView2Missing=Epiktone arayüzü için Microsoft Edge WebView2 Runtime gerekir ve bu bilgisayarda bulunamadı.%n%nİndirme sayfası şimdi açılsın mı? Runtime'ı kurduktan sonra Epiktone'u açın.
english.WebView2Missing=The Epiktone interface needs the Microsoft Edge WebView2 Runtime, which was not found on this computer.%n%nOpen the download page now? Start Epiktone after installing the Runtime.
turkish.DeleteSeparator=İndirilen şarkı ayırıcısı da silinsin mi? (yaklaşık 1 GB)
english.DeleteSeparator=Also delete the downloaded song separator? (about 1 GB)
turkish.DeletingSeparator=Şarkı ayırıcısı siliniyor...
english.DeletingSeparator=Deleting the song separator...
turkish.PresetsKept=Presetleriniz silinmedi. Bulundukları klasör:%n%1
english.PresetsKept=Your presets were kept. They are in:%n%1
turkish.FoldersLeft=Şu klasörler tamamen silinemedi. Epiktone'u ve DAW programınızı kapatıp elle silebilirsiniz:%n%1
english.FoldersLeft=These folders could not be deleted completely. Close Epiktone and your DAW, then delete them by hand:%n%1
turkish.OtherAccount=Epiktone başka bir Windows hesabının izniyle kaldırıldı, bu yüzden kendi hesabınızdaki veriler silinmedi.%n%nPresetleriniz:%n%1%n%nVarsa elle silebileceğiniz klasörler:%n%2
english.OtherAccount=Epiktone was uninstalled with another Windows account's permission, so the data in your own account was not deleted.%n%nYour presets:%n%1%n%nFolders you can delete by hand, if they exist:%n%2

[Types]
Name: "full"; Description: "Standalone + VST3"
Name: "custom"; Description: "{cm:TypeCustom}"; Flags: iscustom

[Components]
Name: "standalone"; Description: "Epiktone Standalone (Epiktone.exe)"; Types: full custom
Name: "vst3"; Description: "{cm:ComponentVst3}"; Types: full custom

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Components: standalone; Flags: unchecked

[InstallDelete]
; File names change with every UI build. {app} is chosen by the user, so only our own
; name patterns, never a whole folder.
Type: files; Name: "{#Vst3Dir}\Contents\x86_64-win\ui\assets\index-*.js"; Components: vst3
Type: files; Name: "{#Vst3Dir}\Contents\x86_64-win\ui\assets\index-*.css"; Components: vst3
Type: files; Name: "{app}\ui\assets\index-*.js"; Components: standalone
Type: files; Name: "{app}\ui\assets\index-*.css"; Components: standalone

[Files]
; Standalone: exe with its ui\ and analyzer\ folders side by side.
Source: "{#StandaloneDir}\Epiktone.exe"; DestDir: "{app}"; Components: standalone; Flags: ignoreversion
Source: "{#StandaloneDir}\ui\*"; DestDir: "{app}\ui"; Components: standalone; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#StandaloneDir}\analyzer\*"; DestDir: "{app}\analyzer"; Components: standalone; Flags: ignoreversion recursesubdirs createallsubdirs skipifsourcedoesntexist
; VST3: the whole bundle, never the inner binary alone.
Source: "{#Vst3Bundle}\*"; DestDir: "{#Vst3Dir}"; Components: vst3; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#RepoDir}\installer\README-dist.txt"; DestDir: "{app}"; DestName: "README.txt"; Flags: ignoreversion
Source: "{#RepoDir}\LICENSE"; DestDir: "{app}"; DestName: "LICENSE.txt"; Flags: ignoreversion

[Icons]
Name: "{group}\{#AppName}"; Filename: "{app}\Epiktone.exe"; Components: standalone
Name: "{group}\{cm:UninstallProgram,{#AppName}}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\Epiktone.exe"; Components: standalone; Tasks: desktopicon

[Run]
Filename: "{app}\Epiktone.exe"; Description: "{cm:LaunchProgram,{#AppName}}"; Components: standalone; Flags: nowait postinstall skipifsilent unchecked

; No [UninstallDelete]: it cannot ask, and would also run in a silent uninstall. The
; code below handles the user's data. Presets in %APPDATA%\Epiktone are always kept.

[Code]
const
  WebView2ClientKey = 'Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';
  WebView2DownloadUrl = 'https://go.microsoft.com/fwlink/p/?LinkId=2124703';
  WTS_CURRENT_SESSION = $FFFFFFFF;
  WTSUserName = 5;
  WTSDomainName = 7;

var
  FoldersLeft: String;

function WTSQuerySessionInformation(Server, Session: LongWord; InfoClass: Integer; var Buffer, Bytes: LongWord): Boolean;
  external 'WTSQuerySessionInformationW@wtsapi32.dll stdcall uninstallonly';
procedure WTSFreeMemory(Buffer: LongWord);
  external 'WTSFreeMemory@wtsapi32.dll stdcall uninstallonly';
function CopyText(Target: String; Source: LongWord; Count: Integer): LongWord;
  external 'lstrcpynW@kernel32.dll stdcall uninstallonly';

function HasVersion(const RootKey: Integer; const SubKey: String): Boolean;
var
  Version: String;
begin
  Result := RegQueryStringValue(RootKey, SubKey, 'pv', Version)
            and (Version <> '') and (Version <> '0.0.0.0');
end;

function IsWebView2Installed: Boolean;
begin
  Result := HasVersion(HKLM, 'SOFTWARE\WOW6432Node\' + WebView2ClientKey)
         or HasVersion(HKLM, 'SOFTWARE\' + WebView2ClientKey)
         or HasVersion(HKCU, 'Software\' + WebView2ClientKey);
end;

// Stops before anything changes; otherwise a silent setup would close the DAW with an
// unsaved project.
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Plugin: String;
  Stream: TFileStream;
begin
  Result := '';
  Plugin := ExpandConstant('{#Vst3Dir}\Contents\x86_64-win\Epiktone.vst3');
  if WizardIsComponentSelected('vst3') and FileExists(Plugin) then
    try
      // A loaded plugin cannot be opened for writing.
      Stream := TFileStream.Create(Plugin, fmOpenReadWrite or fmShareDenyNone);
      Stream.Free;
    except
      Result := FmtMessage(CustomMessage('PluginInUse'), [Plugin]);
    end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  ErrorCode: Integer;
begin
  if (CurStep = ssPostInstall) and (not WizardSilent) and (not IsWebView2Installed) then
  begin
    if MsgBox(CustomMessage('WebView2Missing'), mbConfirmation, MB_YESNO) = IDYES then
      ShellExec('open', WebView2DownloadUrl, '', '', SW_SHOWNORMAL, ewNoWait, ErrorCode);
  end;
end;

function SessionInfo(const InfoClass: Integer): String;
var
  Buffer, Bytes: LongWord;
begin
  Result := '';
  if WTSQuerySessionInformation(0, WTS_CURRENT_SESSION, InfoClass, Buffer, Bytes) then
  begin
    Result := StringOfChar(#0, Bytes div 2);
    CopyText(Result, Buffer, Bytes div 2);
    Result := Copy(Result, 1, Pos(#0, Result) - 1);
    WTSFreeMemory(Buffer);
  end;
end;

// False when a standard user confirmed with an administrator's password: the user
// folders below then belong to the administrator, not to the person at the screen.
function IsOwnAccount: Boolean;
begin
  Result := (CompareText(SessionInfo(WTSUserName), GetUserNameString) = 0)
            and (CompareText(SessionInfo(WTSDomainName), GetEnv('USERDOMAIN')) = 0);
end;

// AnalyzerHost::defaultStateDirectory
function StateDir: String;
begin
  Result := ExpandConstant('{localappdata}\Epiktone');
end;

// The WebView2 user data folder is in here (PluginEditor.cpp).
function TempDataDir: String;
begin
  Result := AddBackslash(GetTempDir) + 'Epiktone';
end;

function PresetsDir: String;
begin
  Result := ExpandConstant('{userappdata}\Epiktone\Presets');
end;

// Everything setup_analyzer.ps1 creates, and the environment used up to 0.1.0.
function SeparatorExists: Boolean;
begin
  Result := DirExists(StateDir + '\analyzer-runtime') or DirExists(StateDir + '\analyzer-runtime.new')
         or DirExists(StateDir + '\analyzer-runtime.old') or DirExists(StateDir + '\analyzer-venv');
end;

function IsLink(const Path: String): Boolean;
var
  Found: TFindRec;
begin
  Result := FindFirst(Path, Found);
  if Result then
  begin
    Result := (Found.Attributes and FILE_ATTRIBUTE_REPARSE_POINT) <> 0;
    FindClose(Found);
  end;
end;

// The user can write to Parent, and this runs elevated. DelTree does not follow links
// at or below its path, but it would follow Parent.
procedure DeleteFolder(const Parent, Name: String);
var
  Path: String;
begin
  Path := Parent + '\' + Name;
  if DirExists(Path) and (IsLink(Parent) or not DelTree(Path, True, True, True)) then
    FoldersLeft := FoldersLeft + Path + #13#10;
end;

procedure AskAndDeleteSeparator;
var
  Status: String;
begin
  if MsgBox(CustomMessage('DeleteSeparator'), mbConfirmation, MB_YESNO) <> IDYES then
    exit;
  Status := UninstallProgressForm.StatusLabel.Caption;
  UninstallProgressForm.StatusLabel.Caption := CustomMessage('DeletingSeparator');
  UninstallProgressForm.Update;
  DeleteFolder(StateDir, 'analyzer-runtime');
  DeleteFolder(StateDir, 'analyzer-runtime.new');
  DeleteFolder(StateDir, 'analyzer-runtime.old');
  DeleteFolder(StateDir, 'analyzer-venv');
  UninstallProgressForm.StatusLabel.Caption := Status;
end;

procedure DeleteTempData;
begin
  DeleteFolder(TempDataDir, 'webview2');
  // Leaves a folder that is not empty.
  if not IsLink(TempDataDir) then
    RemoveDir(TempDataDir);
end;

procedure ShowWhatWasKept;
var
  Text: String;
begin
  if DirExists(PresetsDir) then
    Text := FmtMessage(CustomMessage('PresetsKept'), [PresetsDir]) + #13#10 + #13#10;
  if FoldersLeft <> '' then
    Text := Text + FmtMessage(CustomMessage('FoldersLeft'), [FoldersLeft]);
  if Text <> '' then
    MsgBox(Trim(Text), mbInformation, MB_OK);
end;

// Runs only when uninstalling, never when a new version is installed over an old one.
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if not IsOwnAccount then
  begin
    if (CurUninstallStep = usPostUninstall) and (not UninstallSilent) then
      MsgBox(FmtMessage(CustomMessage('OtherAccount'), ['%APPDATA%\Epiktone\Presets',
             '%LOCALAPPDATA%\Epiktone\analyzer-runtime' + #13#10 + '%TEMP%\Epiktone']), mbInformation, MB_OK);
    exit;
  end;

  // Not in usPostUninstall: the progress window is closed by then.
  if (CurUninstallStep = usUninstall) and (not UninstallSilent) and SeparatorExists then
    AskAndDeleteSeparator;
  if CurUninstallStep = usPostUninstall then
  begin
    DeleteTempData;
    if not UninstallSilent then
      ShowWhatWasKept;
  end;
end;
