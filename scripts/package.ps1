# Builds Epiktone Release and produces the distributable archives (and the
# installer when Inno Setup is already installed). Run from anywhere:
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/package.ps1
# Output: release/Epiktone-<ver>-win64-standalone.zip, release/Epiktone-<ver>-win64-vst3.zip,
#         release/Epiktone-<ver>-win64-setup.exe (only if ISCC.exe is found).
# Keep this file ASCII-only: Windows PowerShell 5.1 reads BOM-less scripts as ANSI.
param(
    [string]$BuildDir = "engine/build-pkg",
    [switch]$SkipUiBuild,
    [switch]$SkipInstaller
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version 2

$repo = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $repo

function Fail([string]$message) {
    Write-Host "PACKAGE FAILED: $message" -ForegroundColor Red
    exit 1
}

function Invoke-Native([string]$label, [scriptblock]$command) {
    Write-Host "==> $label" -ForegroundColor Cyan
    & $command
    if ($LASTEXITCODE -ne 0) { Fail "$label (exit $LASTEXITCODE)" }
}

function Require-Path([string]$path, [string]$what) {
    if (-not (Test-Path -LiteralPath $path)) { Fail "$what missing: $path" }
}

# --- Version (single source: engine/CMakeLists.txt project()) ---------------
$cmakeLists = Get-Content -Raw (Join-Path $repo "engine/CMakeLists.txt")
$match = [regex]::Match($cmakeLists, 'project\(\s*Epiktone\s+VERSION\s+([0-9]+\.[0-9]+\.[0-9]+)')
if (-not $match.Success) { Fail "could not read the version from engine/CMakeLists.txt" }
$version = $match.Groups[1].Value
$pkgVersion = (Get-Content -Raw (Join-Path $repo "package.json") | ConvertFrom-Json).version
if ($pkgVersion -ne $version) {
    Write-Warning "package.json version ($pkgVersion) differs from CMake version ($version); using $version."
}
Write-Host "Epiktone $version" -ForegroundColor Green

# A failed run must not leave older archives that look current.
$release = Join-Path $repo "release"
foreach ($old in @("standalone.zip", "vst3.zip", "setup.exe")) {
    $oldPath = Join-Path $release "Epiktone-$version-win64-$old"
    if (Test-Path -LiteralPath $oldPath) { Remove-Item -LiteralPath $oldPath -Force }
}

# --- Tools -------------------------------------------------------------------
$cmake = "cmake"
if (-not (Get-Command cmake -ErrorAction SilentlyContinue)) {
    $cmake = "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin\cmake.exe"
    Require-Path $cmake "cmake"
}

function Find-Dumpbin {
    $cmd = Get-Command dumpbin.exe -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $roots = @("${env:ProgramFiles(x86)}\Microsoft Visual Studio", "$env:ProgramFiles\Microsoft Visual Studio")
    foreach ($root in $roots) {
        if (-not (Test-Path $root)) { continue }
        $found = Get-ChildItem -Path $root -Filter dumpbin.exe -Recurse -ErrorAction SilentlyContinue |
            Where-Object { $_.FullName -match '\\bin\\Hostx64\\x64\\' } |
            Sort-Object FullName -Descending | Select-Object -First 1
        if ($found) { return $found.FullName }
    }
    return $null
}

function Find-Iscc {
    $cmd = Get-Command ISCC.exe -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $candidates = @(
        "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
        "$env:ProgramFiles\Inno Setup 6\ISCC.exe",
        "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe")
    foreach ($candidate in $candidates) {
        if (Test-Path -LiteralPath $candidate) { return $candidate }
    }
    return $null
}

# --- 1. UI -------------------------------------------------------------------
if (-not $SkipUiBuild) {
    if (-not (Test-Path (Join-Path $repo "node_modules"))) {
        Invoke-Native "npm ci" { npm ci }
    }
    Invoke-Native "npm run build" { npm run build }
}
$dist = Join-Path $repo "dist"
Require-Path (Join-Path $dist "index.html") "dist/index.html (run npm run build)"

# --- 2. Engine (Release, never the localhost dev editor) ----------------------
if ($env:EPICKTONE_DEV) {
    Write-Warning "EPICKTONE_DEV is set; clearing it for this packaging run."
}
$env:EPICKTONE_DEV = $null
$buildPath = Join-Path $repo $BuildDir
Invoke-Native "cmake configure ($BuildDir)" { & $cmake -S engine -B $buildPath -G "Visual Studio 17 2022" -A x64 }
Invoke-Native "cmake build Release" { & $cmake --build $buildPath --config Release --target Epiktone_Standalone Epiktone_VST3 -- /m /v:minimal }

$artefacts = Join-Path $buildPath "Epiktone_artefacts\Release"
$standaloneDir = Join-Path $artefacts "Standalone"
$vst3Bundle = Join-Path $artefacts "VST3\Epiktone.vst3"
$vst3BinDir = Join-Path $vst3Bundle "Contents\x86_64-win"
$exe = Join-Path $standaloneDir "Epiktone.exe"
$vst3Binary = Join-Path $vst3BinDir "Epiktone.vst3"
Require-Path $exe "Standalone exe"
Require-Path $vst3Binary "VST3 binary"
foreach ($analyzerDir in @((Join-Path $standaloneDir "analyzer"), (Join-Path $vst3BinDir "analyzer"))) {
    foreach ($name in @("extract_tone.py", "requirements.txt", "setup_analyzer.ps1")) {
        $built = Join-Path $analyzerDir $name
        Require-Path $built "analyzer file"
        # A stale copy would run against the wrong AnalyzerHost.
        if ((Get-FileHash -LiteralPath $built).Hash -ne (Get-FileHash -LiteralPath (Join-Path $repo "extractor\$name")).Hash) {
            Fail "analyzer file is not the current one: $built"
        }
    }
}

# --- 3. ui/ copies must match dist/ exactly ------------------------------------
function Get-TreeHashes([string]$root) {
    $map = @{}
    if (-not (Test-Path -LiteralPath $root)) { return $map }
    $prefix = (Resolve-Path -LiteralPath $root).Path.TrimEnd('\') + '\'
    Get-ChildItem -LiteralPath $root -Recurse -File | ForEach-Object {
        $map[$_.FullName.Substring($prefix.Length)] = (Get-FileHash -Algorithm SHA256 -LiteralPath $_.FullName).Hash
    }
    return $map
}

function Test-SameTree($a, $b) {
    if ($a.Count -ne $b.Count) { return $false }
    foreach ($key in $a.Keys) {
        if (-not $b.ContainsKey($key) -or $b[$key] -ne $a[$key]) { return $false }
    }
    return $true
}

function Assert-SameLicense([string]$copy) {
    Require-Path $copy "AGPL text"
    if ((Get-FileHash -LiteralPath $copy).Hash -ne (Get-FileHash -LiteralPath $license).Hash) {
        Fail "AGPL text differs from LICENSE: $copy"
    }
}

$license = Join-Path $repo "LICENSE"
Require-Path $license "LICENSE"
$distHashes = Get-TreeHashes $dist
foreach ($uiDir in @((Join-Path $standaloneDir "ui"), (Join-Path $vst3BinDir "ui"))) {
    if (-not (Test-SameTree $distHashes (Get-TreeHashes $uiDir))) {
        Write-Host "==> ui stale or has leftover files, recopying: $uiDir" -ForegroundColor Yellow
        if (Test-Path -LiteralPath $uiDir) { Remove-Item -LiteralPath $uiDir -Recurse -Force }
        Copy-Item -LiteralPath $dist -Destination $uiDir -Recurse
        if (-not (Test-SameTree $distHashes (Get-TreeHashes $uiDir))) { Fail "ui copy does not match dist: $uiDir" }
    }
    Assert-SameLicense (Join-Path $uiDir "licenses\AGPL-3.0.txt")
    Write-Host "ui ok: $uiDir"
}

# --- 4. No dynamic MSVC runtime --------------------------------------------------
$dumpbin = Find-Dumpbin
if ($dumpbin) {
    foreach ($binary in @($exe, $vst3Binary)) {
        $deps = & $dumpbin /nologo /dependents $binary
        if ($LASTEXITCODE -ne 0) { Fail "dumpbin failed on $binary" }
        $bad = $deps | Where-Object { $_ -match '(?i)^\s*(msvcp\d+|vcruntime\d+|concrt\d+|vccorlib\d+)(_\w+)?d?\.dll' }
        if ($bad) { Fail "$binary imports the dynamic MSVC runtime: $($bad -join ', ')" }
        Write-Host "runtime ok (no MSVCP/VCRUNTIME imports): $binary"
    }
} else {
    Write-Warning "dumpbin.exe not found; skipped the MSVC runtime dependency check."
}

# --- 5. Stage and zip ------------------------------------------------------------
$stage = Join-Path $release "stage"
if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
New-Item -ItemType Directory -Force -Path $release | Out-Null

$readme = Join-Path $repo "installer\README-dist.txt"
Require-Path $readme "installer\README-dist.txt"

$saStage = Join-Path $stage "standalone\Epiktone"
New-Item -ItemType Directory -Force -Path $saStage | Out-Null
Copy-Item -LiteralPath $exe -Destination $saStage
Copy-Item -LiteralPath (Join-Path $standaloneDir "ui") -Destination (Join-Path $saStage "ui") -Recurse
Copy-Item -LiteralPath (Join-Path $standaloneDir "analyzer") -Destination (Join-Path $saStage "analyzer") -Recurse
Copy-Item -LiteralPath $readme -Destination (Join-Path $saStage "README.txt")
Copy-Item -LiteralPath $license -Destination (Join-Path $saStage "LICENSE.txt")

$vstStage = Join-Path $stage "vst3"
New-Item -ItemType Directory -Force -Path $vstStage | Out-Null
Copy-Item -LiteralPath $vst3Bundle -Destination (Join-Path $vstStage "Epiktone.vst3") -Recurse
Copy-Item -LiteralPath $readme -Destination (Join-Path $vstStage "README.txt")
Copy-Item -LiteralPath $license -Destination (Join-Path $vstStage "LICENSE.txt")

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
# ZipFile.CreateFromDirectory on .NET Framework writes '\' in entry names; the zip
# spec requires '/', so entries are written one by one.
function New-Zip([string]$sourceDir, [string]$zipPath, [bool]$includeBase) {
    if (Test-Path -LiteralPath $zipPath) { Remove-Item -LiteralPath $zipPath -Force }
    $root = (Resolve-Path -LiteralPath $sourceDir).Path.TrimEnd('\')
    $base = if ($includeBase) { (Split-Path -Leaf $root) + '/' } else { '' }
    $archive = [System.IO.Compression.ZipFile]::Open($zipPath, [System.IO.Compression.ZipArchiveMode]::Create)
    try {
        Get-ChildItem -LiteralPath $root -Recurse -File | Sort-Object FullName | ForEach-Object {
            $name = $base + $_.FullName.Substring($root.Length + 1).Replace('\', '/')
            [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $_.FullName, $name,
                [System.IO.Compression.CompressionLevel]::Optimal)
        }
    } finally {
        $archive.Dispose()
    }
    Require-Path $zipPath "zip"
    Write-Host ("created {0} ({1:N1} MB)" -f $zipPath, ((Get-Item -LiteralPath $zipPath).Length / 1MB)) -ForegroundColor Green
}

$saZip = Join-Path $release "Epiktone-$version-win64-standalone.zip"
$vstZip = Join-Path $release "Epiktone-$version-win64-vst3.zip"
New-Zip $saStage $saZip $true
New-Zip $vstStage $vstZip $false

# --- 6. Installer (only if Inno Setup is already installed) ---------------------
if ($SkipInstaller) {
    Write-Host "Installer skipped (-SkipInstaller)."
} else {
    $iscc = Find-Iscc
    if ($iscc) {
        Invoke-Native "Inno Setup compile" {
            & $iscc "/DAppVersion=$version" "/DSourceDir=$artefacts" "/DOutputDir=$release" "/DRepoDir=$repo" (Join-Path $repo "installer\Epiktone.iss")
        }
        Require-Path (Join-Path $release "Epiktone-$version-win64-setup.exe") "installer exe"
    } else {
        Write-Host "Inno Setup 6 (ISCC.exe) not found; installer skipped." -ForegroundColor Yellow
        Write-Host "  Install Inno Setup 6.3+ from https://jrsoftware.org/isdl.php (or: winget install JRSoftware.InnoSetup)"
        Write-Host "  then run this script again."
    }
}

Write-Host "Done. Artifacts in $release" -ForegroundColor Green
