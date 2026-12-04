$ErrorActionPreference='Stop'
$vsRoot='C:\Program Files\Microsoft Visual Studio\18\Community'
Import-Module (Join-Path $vsRoot 'Common7\Tools\Microsoft.VisualStudio.DevShell.dll')
Enter-VsDevShell -VsInstallPath $vsRoot -SkipAutomaticLocation -DevCmdArguments '-arch=x64 -host_arch=x64' | Out-Null
$sourceRoot=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..')).ProviderPath
$output=Join-Path $PSScriptRoot 'bin'
$null=New-Item -ItemType Directory -Path $output -Force
Push-Location $output
try {
  & cl.exe /nologo /LD /MT /EHsc /std:c++17 /O2 /utf-8 /I (Join-Path $PSScriptRoot 'vendor\imgui') /I (Join-Path $sourceRoot 'reshade-bridge\vendor\reshade') /I (Join-Path $sourceRoot 'reshade-bridge\vendor') (Join-Path $PSScriptRoot 'VisualsOverlay.cpp') /link /OUT:ChartsHubVisuals.addon64 ole32.lib user32.lib
  if($LASTEXITCODE -ne 0){throw 'Dear ImGui panel compilation failed.'}
} finally {Pop-Location}
Get-FileHash -LiteralPath (Join-Path $output 'ChartsHubVisuals.addon64') -Algorithm SHA256
