$ErrorActionPreference = 'Stop'
$moduleFile = 'ChartsHub.CloneHero.Visuals.dll'
$panelFile = 'ChartsHubVisuals.addon64'
Copy-Item -LiteralPath (Join-Path $PSScriptRoot ('source\bin\Release\net6.0\' + $moduleFile)) -Destination (Join-Path $PSScriptRoot $moduleFile) -Force
Copy-Item -LiteralPath (Join-Path $PSScriptRoot ('native-ui\bin\' + $panelFile)) -Destination (Join-Path $PSScriptRoot $panelFile) -Force
$moduleHash = (Get-FileHash -LiteralPath (Join-Path $PSScriptRoot $moduleFile) -Algorithm SHA256).Hash.ToLowerInvariant()
$panelHash = (Get-FileHash -LiteralPath (Join-Path $PSScriptRoot $panelFile) -Algorithm SHA256).Hash.ToLowerInvariant()
$build = [ordered]@{
  build = 'CH-1.1.0.6161-win-x64-c528a4e00fd14392'
  gameAssemblySha256 = 'c528a4e00fd14392e9c436ccd2c5a7ed5ff51907295c4d8cf2434b5175a0122f'
  metadataSha256 = 'ffaa221195ad5f91e3e4954cd52b1de3a58a4c4a9acc4a425248bc8aba326ae3'
}
$manifest = [ordered]@{
  schema = 1; kind = 'optional-game-visuals'; version = '0.1.24'; defaultEnabled = $false
  moduleFile = $moduleFile; moduleSha256 = $moduleHash
  panelFile = $panelFile; panelSha256 = $panelHash; panelApiVersion = 20; imguiVersion = 19250
  loaderVersion = '0.7.3'; gameBinaryIncluded = $false; loaderArchiveIncluded = $false
  supportedBuilds = @($build)
}
$json = ($manifest | ConvertTo-Json -Depth 5) + "`n"
[IO.File]::WriteAllText((Join-Path $PSScriptRoot 'MODULE.json'), $json, (New-Object Text.UTF8Encoding($false)))
[pscustomobject]@{moduleSha256=$moduleHash;panelSha256=$panelHash;installed=$false}|ConvertTo-Json -Compress
