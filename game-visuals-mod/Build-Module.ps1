param([Parameter(Mandatory=$true)][string]$GameRoot)
$ErrorActionPreference='Stop'
$GameRoot=(Resolve-Path -LiteralPath $GameRoot).ProviderPath
$required=@('GameAssembly.dll','MelonLoader\net6\MelonLoader.dll','MelonLoader\Il2CppAssemblies\Il2CppCloneHero.dll')
foreach($name in $required){if(!(Test-Path -LiteralPath (Join-Path $GameRoot $name) -PathType Leaf)){throw "Missing build reference $name"}}
$visualCliHome=Join-Path $PSScriptRoot 'source\obj\cli-home'
$env:DOTNET_CLI_HOME=$visualCliHome
$env:DOTNET_SKIP_FIRST_TIME_EXPERIENCE='1'
$env:DOTNET_CLI_TELEMETRY_OPTOUT='1'
$env:DOTNET_GENERATE_ASPNET_CERTIFICATE='false'
$env:DOTNET_ADD_GLOBAL_TOOLS_TO_PATH='false'
$env:NUGET_PACKAGES=Join-Path $PSScriptRoot 'source\obj\packages'
$cachedPackages=Join-Path $env:USERPROFILE '.nuget\packages'
$restoreOptions=@('--ignore-failed-sources')
if(Test-Path -LiteralPath (Join-Path $cachedPackages 'microsoft.netcore.app.ref\6.0.36')){$restoreOptions=@('--source',$cachedPackages)}
Push-Location (Join-Path $PSScriptRoot 'source')
try {
  & dotnet build 'ChartsHub.CloneHero.Visuals.csproj' -c Release --nologo -p:GameRoot="$GameRoot" @restoreOptions
  if($LASTEXITCODE -ne 0){throw 'Visual adapter compilation failed.'}
} finally {Pop-Location}
$file=Join-Path $PSScriptRoot 'source\bin\Release\net6.0\ChartsHub.CloneHero.Visuals.dll'
[pscustomobject]@{output=$file;sha256=(Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant();installed=$false}|ConvertTo-Json -Compress
