# Optional: builds the analyzer for offline installs. The result goes next to the
# app as analyzer\runtime; AnalyzerHost uses it before anything else, so users
# need no download and no setup. For personal use only, never publish the result: it
# contains the model, whose license is unclear and probably non-commercial.
#   powershell -NoProfile -ExecutionPolicy Bypass -File extractor/build_analyzer.ps1
param(
    [string]$OutDir = (Join-Path (Split-Path -Parent $PSScriptRoot) "release\analyzer-runtime")
)

$ErrorActionPreference = "Stop"
& (Join-Path $PSScriptRoot "setup_analyzer.ps1") -Target $OutDir
if ($LASTEXITCODE) { exit $LASTEXITCODE }

$size = (Get-ChildItem -LiteralPath $OutDir -Recurse -File | Measure-Object Length -Sum).Sum
Write-Host ("Built {0} ({1:N0} MB). Copy it to analyzer\runtime next to Epiktone.exe or Epiktone.vst3." -f $OutDir, ($size / 1MB))
