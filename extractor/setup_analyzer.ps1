# Installs the optional Epiktone analyzer: a private Python with Demucs.
# Started by the app (AnalyzerHost::install) or by hand:
#   powershell -NoProfile -ExecutionPolicy Bypass -File setup_analyzer.ps1
# Everything goes into one folder that can simply be deleted:
#   %LOCALAPPDATA%\Epiktone\analyzer-runtime
# The Python installed on the computer, if any, is neither used nor changed.
# A new runtime is built next to the old one and swapped in at the end, so a
# failed or cancelled run leaves a working analyzer alone.
#
# Lines for the app: EPIKTONE-STAGE <name>, EPIKTONE-ERROR <code> <detail>.
# Keep this file ASCII-only: Windows PowerShell 5.1 reads BOM-less scripts as ANSI.
param(
    [string]$Target = (Join-Path $env:LOCALAPPDATA "Epiktone\analyzer-runtime"),
    [double]$NeedGB = 2.5
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
# The app reads UTF-8; the default is the OEM code page, which garbles Turkish errors.
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
$here = Split-Path -Parent $MyInvocation.MyCommand.Path

# The official python.org package for embedding a full Python (nuget.org/packages/python).
$pythonUrl = "https://api.nuget.org/v3-flatcontainer/python/3.12.10/python.3.12.10.nupkg"
$pythonSha256 = "0EB85C2DFCCCCF1B17352DE4C397F69194035B7D37149EACC16F1147D93DE3B8"

function Stop-Setup([string]$code, [string]$detail) {
    Write-Output "EPIKTONE-ERROR $code $detail"
    if (Test-Path -LiteralPath $work) { Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue }
    exit 1
}

# A DAW may set these for its own Python.
Get-ChildItem Env: | Where-Object { $_.Name -like "PYTHON*" -or $_.Name -like "PIP_*" } |
    ForEach-Object { Remove-Item "Env:$($_.Name)" }

$Target = [IO.Path]::GetFullPath($Target)
$work = "$Target.new"
$old = "$Target.old"

Write-Output "EPIKTONE-STAGE space"
$drive = New-Object IO.DriveInfo ([IO.Path]::GetPathRoot($Target))
$free = $drive.AvailableFreeSpace / 1GB
if ($free -lt $NeedGB) {
    $inv = [Globalization.CultureInfo]::InvariantCulture
    Stop-Setup "disk-space" ("{0} {1} GB / {2} GB" -f $drive.Name, $free.ToString("0.0", $inv), $NeedGB.ToString("0.0", $inv))
}

try {
    # Killed between the two moves at the end: the old runtime is the only one left.
    if ((Test-Path -LiteralPath $old) -and -not (Test-Path -LiteralPath $Target)) { Move-Item -LiteralPath $old -Destination $Target }
    foreach ($left in @($work, $old)) { if (Test-Path -LiteralPath $left) { Remove-Item -LiteralPath $left -Recurse -Force } }
    New-Item -ItemType Directory -Force -Path (Join-Path $work "temp") | Out-Null
} catch { Stop-Setup "install" $_.Exception.Message }

# pip unpacks downloads here; a cancelled run then leaves nothing in the user's TEMP.
$env:TEMP = $env:TMP = Join-Path $work "temp"

Write-Output "EPIKTONE-STAGE python"
$package = Join-Path $work "python.nupkg"
try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -UseBasicParsing -Uri $pythonUrl -OutFile $package
} catch { Stop-Setup "network" $_.Exception.Message }
if ((Get-FileHash -Algorithm SHA256 -LiteralPath $package).Hash -ne $pythonSha256) {
    Stop-Setup "install" "The Python download does not match its expected checksum."
}
try {
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::ExtractToDirectory($package, (Join-Path $work "package"))
    Get-ChildItem -LiteralPath (Join-Path $work "package\tools") | Move-Item -Destination $work
    Remove-Item -LiteralPath (Join-Path $work "package") -Recurse -Force
    Remove-Item -LiteralPath $package -Force
} catch { Stop-Setup "install" $_.Exception.Message }
$python = Join-Path $work "python.exe"

Write-Output "EPIKTONE-STAGE packages"
# --no-cache-dir: do not leave a second copy of the downloads on the disk.
& $python -I -X utf8 -m pip install --no-input --no-cache-dir --no-warn-script-location `
    --disable-pip-version-check --progress-bar raw -r (Join-Path $here "requirements.txt")
if ($LASTEXITCODE -ne 0) { Stop-Setup "packages" }

Write-Output "EPIKTONE-STAGE weights"
New-Item -ItemType Directory -Force -Path (Join-Path $work "torch-home") | Out-Null
# Also proves that the packages import and the model loads.
& $python -I -X utf8 (Join-Path $here "extract_tone.py") --fetch-model
if ($LASTEXITCODE -ne 0) { Stop-Setup "model" }

Write-Output "EPIKTONE-STAGE finish"
try {
    Remove-Item -LiteralPath $env:TEMP -Recurse -Force
    if (Test-Path -LiteralPath $Target) { Move-Item -LiteralPath $Target -Destination $old }
    Move-Item -LiteralPath $work -Destination $Target
} catch {
    if ((Test-Path -LiteralPath $old) -and -not (Test-Path -LiteralPath $Target)) { Move-Item -LiteralPath $old -Destination $Target }
    Stop-Setup "in-use" $_.Exception.Message
}
if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old -Recurse -Force -ErrorAction SilentlyContinue }
Write-Output "Epiktone analyzer installed: $Target"
