Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$script:QiLoaderSha='5b2b2f3d1cd42b59ec886c5bdc2663edae87a0097a4f4a8f58c0965a99dda416'
$script:QiLoaderUri='https://github.com/LavaGang/MelonLoader/releases/download/v0.7.3/MelonLoader.x64.zip'
$script:QiLoaderBytes=20155622
$script:QiBuilds=@(
 @{build='CH-1.1.0.6161-win-x64-c528a4e00fd14392';gameAssemblySha256='c528a4e00fd14392e9c436ccd2c5a7ed5ff51907295c4d8cf2434b5175a0122f';metadataSha256='ffaa221195ad5f91e3e4954cd52b1de3a58a4c4a9acc4a425248bc8aba326ae3'},
 @{build='CH-1.1.0.6142-win-x64-12bc21e5a88a2fc9';gameAssemblySha256='12bc21e5a88a2fc9abc259d5d67f24835145eabca6c3f863b075ba37ad75f197';metadataSha256='5f14231810f2641639167eb72956e85cced2f36cb4a84682bdefb1e9da3e3d42'}
)
$script:QiExeSha='3ff57876872fdeac94cf88052a69b19e70c7fc58a70919353c9bfcf64dfd2c87'
$script:QiPreviousModuleSha='a628b64502b5b7e88dbf59d8e310422d4d644da9506191c19c53c3b94a9736e0'
function Get-QiDigest([string]$File){$s=[IO.File]::OpenRead($File);$a=[Security.Cryptography.SHA256]::Create();try{([BitConverter]::ToString($a.ComputeHash($s))).Replace('-','').ToLowerInvariant()}finally{$a.Dispose();$s.Dispose()}}
function Assert-QiNoLinks([string]$Path){for($at=[IO.Path]::GetFullPath($Path);$at;$at=[IO.Path]::GetDirectoryName($at)){if((Test-Path -LiteralPath $at) -and ((Get-Item -LiteralPath $at -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Linked paths are refused.'}}}
function Get-QiChild([string]$Root,[string]$Relative){
 if([string]::IsNullOrWhiteSpace($Relative) -or [IO.Path]::IsPathRooted($Relative) -or $Relative.Contains(':')){throw 'Invalid relative installation path.'}
 $parts=$Relative.Replace('\','/').Split('/');if(@($parts|Where-Object {$_ -in @('','..','.') -or $_.EndsWith('.') -or $_.EndsWith(' ')}).Count){throw 'Invalid relative installation segment.'}
 $base=[IO.Path]::GetFullPath($Root).TrimEnd('\','/');$path=[IO.Path]::GetFullPath((Join-Path $base $Relative))
 if(!$path.StartsWith($base+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)){throw 'Installation escaped the selected folder.'}
 Assert-QiNoLinks $path
 for($parent=[IO.Path]::GetDirectoryName($path);$parent -and $parent.Length -ge $base.Length;$parent=[IO.Path]::GetDirectoryName($parent)){if([IO.File]::Exists($parent)){throw 'A file blocks an installation directory.'}}
 $path
}
function Get-QiBuild([string]$GameRoot){
 Assert-QiNoLinks $GameRoot
 $exe=Get-QiDigest (Get-QiChild $GameRoot 'Clone Hero.exe')
 $assembly=Get-QiDigest (Get-QiChild $GameRoot 'GameAssembly.dll')
 $metadata=Get-QiDigest (Get-QiChild $GameRoot 'Clone Hero_Data/il2cpp_data/Metadata/global-metadata.dat')
 $matches=@($script:QiBuilds|Where-Object {$_.gameAssemblySha256 -ceq $assembly -and $_.metadataSha256 -ceq $metadata})
 if($exe -cne $script:QiExeSha -or $matches.Count -ne 1){throw 'Quick Import supports only the exact Clone Hero 1.1.0.6161 and 1.1.0.6142 Windows x64 final builds.'}
 $matches[0]
}
function Assert-QiProgram([string]$GameRoot){$null=Get-QiBuild $GameRoot}
function Get-QiModule([string]$PackageRoot,[object]$Build){
 $manifest=Get-Content -LiteralPath (Get-QiChild $PackageRoot 'MODULE.json') -Raw|ConvertFrom-Json
 $matches=@($manifest.supportedBuilds|Where-Object {$_.build -ceq $Build.build -and $_.gameAssemblySha256 -ceq $Build.gameAssemblySha256 -and $_.metadataSha256 -ceq $Build.metadataSha256})
 if($manifest.kind -cne 'production-candidate' -or $matches.Count -ne 1){throw 'Production module manifest required for this exact game build.'}
 $path=Get-QiChild $PackageRoot 'ChartsHub.QuickImport.dll'
 if((Get-QiDigest $path) -cne $manifest.moduleSha256){throw 'Module identity differs from its reviewed manifest.'}
 [pscustomobject]@{path=$path;sha256=$manifest.moduleSha256}
}
function Assert-QiClosed([string]$GameRoot){
 $base=[IO.Path]::GetFullPath($GameRoot).TrimEnd('\','/');$launcher=[IO.Path]::GetDirectoryName($base)
 foreach($process in @(Get-Process -Name 'Clone Hero','CloneHero','Clone Hero Launcher','ch_launcher' -ErrorAction SilentlyContinue)){
  try{$path=$process.Path}catch{throw 'Cannot verify whether the game is closed.'}
  if(!$path){throw 'Cannot verify whether the game is closed.'}
  if($path.StartsWith($base+'\',[StringComparison]::OrdinalIgnoreCase) -or $path -in @((Join-Path $launcher 'Clone Hero Launcher.exe'),(Join-Path $launcher 'ch_launcher.exe'))){throw 'Close Clone Hero and its launcher before applying changes.'}
 }
}
function Get-QiLoaderEntries([string]$LoaderZip){
 Assert-QiNoLinks $LoaderZip;if((Get-QiDigest $LoaderZip) -ne $script:QiLoaderSha){throw 'The official MelonLoader 0.7.3 x64 archive identity differs.'}
 Add-Type -AssemblyName System.IO.Compression.FileSystem;$zip=[IO.Compression.ZipFile]::OpenRead($LoaderZip)
 try{foreach($entry in $zip.Entries){if($entry.FullName.EndsWith('/')){continue};$name=$entry.FullName.Replace('\','/');if($name -ne 'version.dll' -and !$name.StartsWith('MelonLoader/',[StringComparison]::Ordinal)){throw 'Unexpected loader archive entry.'};$stream=$entry.Open();$a=[Security.Cryptography.SHA256]::Create();try{[pscustomobject]@{relative=$name;sha256=([BitConverter]::ToString($a.ComputeHash($stream))).Replace('-','').ToLowerInvariant();kind='loader';source=$name}}finally{$a.Dispose();$stream.Dispose()}}}finally{$zip.Dispose()}
}
function Find-QiSongsRoot([string]$GameRoot,[string]$DocumentsDirectory,[string]$SongsHint){
 $portable=Join-Path $GameRoot 'PlayerData'
 $data=if([IO.Directory]::Exists($portable)){$portable}elseif($DocumentsDirectory){Join-Path $DocumentsDirectory 'Clone Hero'}else{return}
 $settings=Join-Path $data 'settings.ini'
 if(![IO.File]::Exists($settings)){return}
 Assert-QiNoLinks $settings
 $stream=[IO.File]::Open($settings,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
 try{
  if($stream.Length -gt 65536){return}
  $reader=[IO.StreamReader]::new($stream,[Text.UTF8Encoding]::new($false,$true),$true)
  try{$lines=$reader.ReadToEnd() -split '\r?\n'}finally{$reader.Dispose()}
 }finally{$stream.Dispose()}
 $section=''
 $roots=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
 foreach($line in $lines){
  if($line -match '^\s*\[([^\]]+)\]\s*$'){$section=$Matches[1];continue}
  if($section -ne 'directories' -or $line -notmatch '^\s*path[0-9]+\s*=\s*(.*)$'){continue}
  $value=$Matches[1].Trim()
  if(!$value){continue}
  if($value -notmatch '^[A-Za-z]:[\\/][^<>:"|?*\x00-\x1f]*$'){return}
  $root=[IO.Path]::GetFullPath($value)
  if($root -eq [IO.Path]::GetPathRoot($root) -or ![IO.Directory]::Exists($root)){return}
  Assert-QiNoLinks $root
  [void]$roots.Add($root.TrimEnd('\','/'))
 }
 if($roots.Count -gt 1){
  if($SongsHint -match '^[A-Za-z]:[\\/][^<>:"|?*\x00-\x1f]*$'){
   $hint=[IO.Path]::GetFullPath($SongsHint).TrimEnd('\','/')
   if($roots.Contains($hint)){return $hint}
  }
  return
 }
 if($roots.Count -eq 1){return $roots | Select-Object -First 1}
 $songs=Join-Path $data 'Songs'
 if([IO.Directory]::Exists($songs)){Assert-QiNoLinks $songs;return $songs}
}

# Keep the official archive in the caller's temporary stream. Redirects are
# restricted to GitHub's asset hosts and the body is bounded before writing.
function Receive-QiLoaderArchive([IO.Stream]$OutputStream){
 $uri=[Uri]$script:QiLoaderUri
 $clock=[Diagnostics.Stopwatch]::StartNew()
 for($hop=0;$hop -lt 4;$hop++){
  if($uri.Scheme -ne 'https' -or !$uri.IsDefaultPort -or $uri.UserInfo -or
     $uri.Host -notin @('github.com','release-assets.githubusercontent.com','objects.githubusercontent.com')){
   throw 'Unexpected MelonLoader archive redirect.'
  }
  $request=[Net.HttpWebRequest][Net.WebRequest]::Create($uri)
  $request.AllowAutoRedirect=$false
  $request.Timeout=20000
  $request.ReadWriteTimeout=20000
  $response=$request.GetResponse()
  try{
   $status=[int]$response.StatusCode
   if($status -in @(301,302,303,307,308)){
    $location=$response.Headers['Location']
    if(!$location){throw 'Missing MelonLoader archive redirect.'}
    $uri=[Uri]::new($uri,$location)
    continue
   }
   if($status -ne 200 -or ($response.ContentLength -ge 0 -and $response.ContentLength -ne $script:QiLoaderBytes)){
    throw 'Unexpected MelonLoader archive response.'
   }
   $stream=$response.GetResponseStream()
   try{
    $buffer=[byte[]]::new(65536)
    $count=0
    while(($read=$stream.Read($buffer,0,$buffer.Length)) -gt 0){
     $count+=$read
     if($count -gt $script:QiLoaderBytes -or $clock.Elapsed.TotalSeconds -gt 120){throw 'MelonLoader download exceeded its limits.'}
     $OutputStream.Write($buffer,0,$read)
    }
    if($count -ne $script:QiLoaderBytes){throw 'Incomplete MelonLoader archive.'}
   }finally{$stream.Dispose()}
   return
  }finally{$response.Dispose()}
 }
 throw 'Too many MelonLoader archive redirects.'
}
function New-QiInstallPlan([string]$GameRoot,[string]$SongsRoot,[string]$PackageRoot,[string]$LoaderZip,[bool]$EnableBeta=$false){
 $game=[IO.Path]::GetFullPath($GameRoot).TrimEnd('\','/');$songs=[IO.Path]::GetFullPath($SongsRoot).TrimEnd('\','/');$package=[IO.Path]::GetFullPath($PackageRoot)
 $build=Get-QiBuild $game;Assert-QiNoLinks $songs;if(![IO.Directory]::Exists($songs)){throw 'Select an existing Songs folder; no library is created or scanned.'}
 $module=Get-QiModule $package $build
 $files=New-Object Collections.Generic.List[object]
 foreach($entry in @(Get-QiLoaderEntries $LoaderZip)){$files.Add($entry)}
 $files.Add([pscustomobject]@{relative='Mods/ChartsHub.QuickImport.dll';sha256=$module.sha256;kind='module';source=$module.path})
 $loaderConfig=Join-Path $package 'Loader.defaults.cfg'
 if(!(Test-Path -LiteralPath (Get-QiChild $game 'UserData/Loader.cfg'))){$files.Add([pscustomobject]@{relative='UserData/Loader.cfg';sha256=(Get-QiDigest $loaderConfig);kind='settings';source=$loaderConfig})}
 $configRelative='UserData/ChartsHubQuickImport/config.json';$receiptRelative='UserData/ChartsHubQuickImport/install-receipt.json'
 if(Test-Path -LiteralPath (Get-QiChild $game $receiptRelative)){throw 'A receipt already exists. Review or uninstall that installation first.'}
 if(Test-Path -LiteralPath (Get-QiChild $game $configRelative)){throw 'An existing Quick Import configuration is preserved. Review it before installation.'}
 $new=New-Object Collections.Generic.List[object];$preserved=New-Object Collections.Generic.List[string]
 foreach($entry in $files){$target=Get-QiChild $game $entry.relative;if(Test-Path -LiteralPath $target){if(![IO.File]::Exists($target) -or (Get-QiDigest $target) -ne $entry.sha256){throw ('Existing file differs and will not be overwritten: '+$entry.relative)};$preserved.Add($entry.relative)}else{$new.Add($entry)}}
 [pscustomobject]@{schema=1;kind='chartshub-quick-import-install-plan';gameRoot=$game;build=$build.build;songsRoot=$songs;packageRoot=$package;loaderZip=[IO.Path]::GetFullPath($LoaderZip);enableBeta=$EnableBeta;newFiles=@($new.ToArray());preservedFiles=@($preserved.ToArray());configRelative=$configRelative;receiptRelative=$receiptRelative;gameProgramBytesChanged=$false;gameProfilesRead=$false;songsScanned=$false;gameLaunched=$false}
}
function New-QiDirectory([string]$Root,[string]$Directory,[Collections.Generic.List[string]]$Created){
 if([IO.Directory]::Exists($Directory)){return};$pending=New-Object Collections.Generic.List[string]
 for($at=$Directory;$at -and ![IO.Directory]::Exists($at);$at=[IO.Path]::GetDirectoryName($at)){if(!$at.StartsWith($Root+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Directory escaped the game folder.'};$pending.Add($at)}
 for($i=$pending.Count-1;$i -ge 0;$i--){Assert-QiNoLinks $pending[$i];[IO.Directory]::CreateDirectory($pending[$i])|Out-Null;$Created.Add($pending[$i])}
}
function Write-QiNewFile([string]$Root,[string]$Relative,[IO.Stream]$SourceStream,[string]$Expected,[Collections.Generic.List[object]]$CreatedFiles,[Collections.Generic.List[string]]$CreatedDirectories){
 $target=Get-QiChild $Root $Relative;New-QiDirectory $Root ([IO.Path]::GetDirectoryName($target)) $CreatedDirectories
 $output=New-Object IO.FileStream($target,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
 $record=[pscustomobject]@{relative=$Relative;sha256=$Expected};$CreatedFiles.Add($record)
 try{try{$SourceStream.CopyTo($output);$output.Flush($true)}finally{$output.Dispose()}}catch{try{$record.sha256=Get-QiDigest $target}catch{};throw}
 $actual=Get-QiDigest $target;$record.sha256=$actual
 if($Expected -and $actual -ne $Expected){throw ('Written file identity differs: '+$Relative)}
}
function Invoke-QiInstall([object]$Plan){
 Assert-QiClosed $Plan.gameRoot
 $fresh=New-QiInstallPlan $Plan.gameRoot $Plan.songsRoot $Plan.packageRoot $Plan.loaderZip $Plan.enableBeta
 if($fresh.build -cne $Plan.build -or ($fresh.newFiles.relative -join '|') -ne ($Plan.newFiles.relative -join '|')){throw 'Installation files changed since review.'}
 $created=New-Object Collections.Generic.List[object];$directories=New-Object Collections.Generic.List[string]
 Add-Type -AssemblyName System.IO.Compression.FileSystem;$zip=[IO.Compression.ZipFile]::OpenRead($Plan.loaderZip)
 try{
  foreach($file in $Plan.newFiles){if($file.kind -eq 'loader'){$sourceStream=$zip.GetEntry($file.source).Open()}else{$sourceStream=[IO.File]::OpenRead($file.source)};try{Write-QiNewFile $Plan.gameRoot $file.relative $sourceStream $file.sha256 $created $directories}finally{$sourceStream.Dispose()}}
  $bytes=New-Object byte[] 32;$rng=[Security.Cryptography.RandomNumberGenerator]::Create();try{$rng.GetBytes($bytes)}finally{$rng.Dispose()};$token=([BitConverter]::ToString($bytes)).Replace('-','').ToLowerInvariant()
  $config=[ordered]@{schema=1;enabled=[bool]$Plan.enableBeta;songsRoot=$Plan.songsRoot;token=$token};$text=$config|ConvertTo-Json
  $sourceStream=New-Object IO.MemoryStream(,[Text.Encoding]::UTF8.GetBytes($text));try{Write-QiNewFile $Plan.gameRoot $Plan.configRelative $sourceStream '' $created $directories}finally{$sourceStream.Dispose()}
  if((Get-QiBuild $Plan.gameRoot).build -cne $Plan.build){throw 'Clone Hero changed during setup.'}
  $receipt=[ordered]@{schema=1;kind='chartshub-quick-import-owned-install';installedUtc=[DateTime]::UtcNow.ToString('o');gameRoot=$Plan.gameRoot;build=$Plan.build;files=@($created.ToArray());createdDirectories=@($directories.ToArray());preservedFiles=$Plan.preservedFiles;programBytesUnchanged=$true;profilesAccessed=$false;songsAccessed=$false;gameLaunched=$false}
  $receiptPath=Get-QiChild $Plan.gameRoot $Plan.receiptRelative;$receiptText=$receipt|ConvertTo-Json -Depth 12
  $receiptTemporary=$Plan.receiptRelative+'.'+[Guid]::NewGuid().ToString('N')+'.tmp'
  $sourceStream=New-Object IO.MemoryStream(,(New-Object Text.UTF8Encoding($false)).GetBytes($receiptText))
  try{Write-QiNewFile $Plan.gameRoot $receiptTemporary $sourceStream '' $created $directories}finally{$sourceStream.Dispose()}
  # Same-directory publication never overwrites an existing receipt; the temporary
  # belongs to this operation and is covered by failure cleanup before publication.
  [IO.File]::Move((Get-QiChild $Plan.gameRoot $receiptTemporary),$receiptPath)
  $created[$created.Count-1].relative=$Plan.receiptRelative
  [pscustomobject]@{result='INSTALLED_BETA_OPTIONAL';receipt=$receiptPath;enabled=[bool]$Plan.enableBeta;newFiles=$created.Count;preservedFiles=$Plan.preservedFiles.Count;gameLaunched=$false;programBytesUnchanged=$true;profilesAccessed=$false;songsScanned=$false}
 }catch{
  $failure=$_.Exception.Message;$kept=New-Object Collections.Generic.List[string]
  foreach($file in @($created.ToArray())|Sort-Object relative -Descending){$path=Get-QiChild $Plan.gameRoot $file.relative;if([IO.File]::Exists($path) -and (Get-QiDigest $path) -eq $file.sha256){Remove-Item -LiteralPath $path -Force}else{$kept.Add($file.relative)}}
  foreach($dir in @($directories.ToArray())|Sort-Object Length -Descending){if([IO.Directory]::Exists($dir) -and @([IO.Directory]::EnumerateFileSystemEntries($dir)).Count -eq 0){Remove-Item -LiteralPath $dir -Force}}
  throw ('Installation stopped; newly created unchanged files rolled back. Preserved modified files: '+$kept.Count+'. Reason: '+$failure)
 }finally{$zip.Dispose()}
}
function New-QiUpgradePlan([string]$GameRoot,[string]$PackageRoot){
 $game=[IO.Path]::GetFullPath($GameRoot).TrimEnd('\','/');$package=[IO.Path]::GetFullPath($PackageRoot)
 $build=Get-QiBuild $game
 $source=Get-QiModule $package $build
 $moduleRelative='Mods/ChartsHub.QuickImport.dll'
 $configPath=Get-QiChild $game 'UserData/ChartsHubQuickImport/config.json'
 $receiptPath=Get-QiChild $game 'UserData/ChartsHubQuickImport/install-receipt.json'
 if((Get-Item -LiteralPath $receiptPath).Length -gt 262144 -or (Get-Item -LiteralPath $configPath).Length -gt 8192){throw 'Oversized Quick Import receipt or settings refused.'}
 $receipt=Get-Content -LiteralPath $receiptPath -Raw|ConvertFrom-Json
 if($receipt.schema -ne 1 -or $receipt.kind -cne 'chartshub-quick-import-owned-install' -or $receipt.gameRoot -ine $game -or $receipt.build -notin @($script:QiBuilds.build)){
  throw 'Quick Import receipt does not belong to this supported game.'
 }
 $records=@($receipt.files|Where-Object {$_.relative -ceq $moduleRelative})
 $modulePath=Get-QiChild $game $moduleRelative
 $installed=Get-QiDigest $modulePath
 if($records.Count -ne 1){throw 'Quick Import module is absent from the installation receipt.'}
 if($records[0].sha256 -ceq $source.sha256 -and $installed -ceq $source.sha256){return}
 if($records[0].sha256 -cne $script:QiPreviousModuleSha){throw 'Only the original ChartsHub Quick Import 0.1.0 can be upgraded here.'}
 if((Get-QiDigest (Get-QiChild $game 'MelonLoader/net6/MelonLoader.dll')) -cne 'bdd43dc0f3893c208c95389b863ab61c967ae14204da0dd8051647e754c8709b'){
  throw 'The existing MelonLoader files do not match Quick Import requirements.'
 }
 $config=Get-Content -LiteralPath $configPath -Raw|ConvertFrom-Json
 if($config.schema -ne 1 -or $config.enabled -isnot [bool] -or $config.songsRoot -notmatch '^[A-Za-z]:[\\/][^<>:"|?*\x00-\x1f]*$'){
  throw 'Quick Import settings do not identify an existing Songs folder.'
 }
 $songs=[IO.Path]::GetFullPath($config.songsRoot).TrimEnd('\','/')
 Assert-QiNoLinks $songs
 if(![IO.Directory]::Exists($songs)){throw 'The existing Quick Import Songs folder is unavailable.'}
 $backupPath=Get-QiChild $game 'UserData/ChartsHubQuickImport/ChartsHub.QuickImport.0.1.0.dll.bak'
 $backupExists=[IO.File]::Exists($backupPath)
 if($backupExists -and (Get-QiDigest $backupPath) -cne $script:QiPreviousModuleSha){throw 'The existing Quick Import backup differs and will be preserved.'}
 if($installed -cne $script:QiPreviousModuleSha -and !($backupExists -and $installed -ceq $source.sha256)){
  throw 'The existing Quick Import module was modified and will be preserved.'
 }
 [pscustomobject]@{
  kind='chartshub-quick-import-upgrade-plan';gameRoot=$game;packageRoot=$package;songsRoot=$songs;build=$build.build;enabled=$config.enabled
  module=$modulePath;moduleSource=$source.path;moduleSha256=$source.sha256;installedSha256=$installed
  config=$configPath;configSha256=(Get-QiDigest $configPath);receipt=$receiptPath;receiptSha256=(Get-QiDigest $receiptPath);backup=$backupPath
  backupExists=$backupExists;gameLaunched=$false
 }
}
function Invoke-QiUpgrade([object]$Plan){
 Assert-QiClosed $Plan.gameRoot
 $fresh=New-QiUpgradePlan $Plan.gameRoot $Plan.packageRoot
 if(!$fresh -or $fresh.build -cne $Plan.build -or $fresh.installedSha256 -cne $Plan.installedSha256 -or
    $fresh.receiptSha256 -cne $Plan.receiptSha256 -or $fresh.configSha256 -cne $Plan.configSha256 -or $fresh.moduleSha256 -cne $Plan.moduleSha256){
  throw 'Quick Import files changed since upgrade review.'
 }
 $receipt=Get-Content -LiteralPath $fresh.receipt -Raw|ConvertFrom-Json
 ($receipt.files|Where-Object {$_.relative -ceq 'Mods/ChartsHub.QuickImport.dll'}).sha256=$fresh.moduleSha256
 $receipt.build=$fresh.build
 $nonce=[Guid]::NewGuid().ToString('N')
 $moduleStage=$fresh.module+'.'+$nonce+'.tmp';$receiptStage=$fresh.receipt+'.'+$nonce+'.tmp'
 $backupStage=$fresh.backup+'.'+$nonce+'.tmp'
 $stagedModule=$false;$stagedReceipt=$false;$stagedBackup=$false
 try{
  if(!$fresh.backupExists){
   [IO.File]::Copy($fresh.module,$backupStage,$false);$stagedBackup=$true
   if((Get-QiDigest $backupStage) -cne $script:QiPreviousModuleSha){throw 'Quick Import backup failed verification.'}
   [IO.File]::Move($backupStage,$fresh.backup);$stagedBackup=$false
  }
  if($fresh.installedSha256 -cne $fresh.moduleSha256){
   [IO.File]::Copy($fresh.moduleSource,$moduleStage,$false);$stagedModule=$true
   if((Get-QiDigest $moduleStage) -cne $fresh.moduleSha256){throw 'Staged Quick Import module failed verification.'}
  }
  $stream=[IO.File]::Open($receiptStage,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None);$stagedReceipt=$true
  try{
   $bytes=[Text.Encoding]::UTF8.GetBytes(($receipt|ConvertTo-Json -Depth 12))
   $stream.Write($bytes,0,$bytes.Length);$stream.Flush($true)
  }finally{$stream.Dispose()}
  Assert-QiClosed $fresh.gameRoot
  if((Get-QiDigest $fresh.module) -cne $fresh.installedSha256 -or (Get-QiDigest $fresh.receipt) -cne $fresh.receiptSha256 -or
     (Get-QiDigest $fresh.config) -cne $fresh.configSha256 -or (Get-QiDigest $fresh.backup) -cne $script:QiPreviousModuleSha){
   throw 'Quick Import files changed during the upgrade.'
  }
  if($stagedModule){[IO.File]::Replace($moduleStage,$fresh.module,[NullString]::Value);$stagedModule=$false}
  # If this replacement is interrupted, rerun setup. The next plan recognizes
  # the new module plus original receipt and the exact saved previous module.
  [IO.File]::Replace($receiptStage,$fresh.receipt,[NullString]::Value);$stagedReceipt=$false
  [pscustomobject]@{result='INSTALLED_BETA_OPTIONAL';upgraded=$true;enabled=$fresh.enabled;backup=$fresh.backup;receipt=$fresh.receipt;gameRoot=$fresh.gameRoot;songsRoot=$fresh.songsRoot;gameLaunched=$false}
 }finally{
  if($stagedModule){[IO.File]::Delete($moduleStage)}
  if($stagedReceipt){[IO.File]::Delete($receiptStage)}
  if($stagedBackup){[IO.File]::Delete($backupStage)}
 }
}
function New-QiUninstallPlan([string]$GameRoot){
 $game=[IO.Path]::GetFullPath($GameRoot).TrimEnd('\','/');Assert-QiProgram $game;$relative='UserData/ChartsHubQuickImport/install-receipt.json';$receiptFile=Get-QiChild $game $relative
 if((Get-Item -LiteralPath $receiptFile).Length -gt 262144){throw 'Oversized receipt refused.'};$receipt=Get-Content -LiteralPath $receiptFile -Raw|ConvertFrom-Json
 if($receipt.schema -ne 1 -or $receipt.kind -ne 'chartshub-quick-import-owned-install' -or $receipt.gameRoot -ine $game){throw 'Receipt does not belong to this game folder.'}
 # A nested or linked extension directory is conservatively a loader dependency.
 # Do not descend into it: another mod may load from any subdirectory.
 $shared=$false
 foreach($folder in @('Mods','Plugins')){
  $dir=Get-QiChild $game $folder
  if([IO.Directory]::Exists($dir)){
   Assert-QiNoLinks $dir
   foreach($other in @(Get-ChildItem -LiteralPath $dir -Force)){
    if($other.PSIsContainer -or ($other.Attributes -band [IO.FileAttributes]::ReparsePoint)){$shared=$true;continue}
    if($other.Extension -ieq '.dll'){
     $own=@($receipt.files|Where-Object {$_.relative.Replace('\','/') -ieq ($folder+'/'+$other.Name)})
     if($own.Count -ne 1 -or (Get-QiDigest $other.FullName) -ne $own[0].sha256){$shared=$true}
    }
   }
  }
 }
 $remove=New-Object Collections.Generic.List[object];$keep=New-Object Collections.Generic.List[string]
 foreach($file in $receipt.files){$rel=$file.relative.Replace('\','/');$isLoader=$rel -eq 'version.dll' -or $rel.StartsWith('MelonLoader/',[StringComparison]::Ordinal)
  if(!$isLoader -and $rel -notin @('Mods/ChartsHub.QuickImport.dll','UserData/ChartsHubQuickImport/config.json','UserData/Loader.cfg')){throw 'Unexpected owned-file receipt path.'}
  $path=Get-QiChild $game $rel
  if(($shared -and ($isLoader -or $rel -eq 'UserData/Loader.cfg')) -or ![IO.File]::Exists($path) -or (Get-QiDigest $path) -ne $file.sha256){$keep.Add($rel)}else{$remove.Add([pscustomobject]@{relative=$rel;sha256=$file.sha256})}
 }
 [pscustomobject]@{schema=1;kind='chartshub-quick-import-uninstall-plan';gameRoot=$game;receipt=$receiptFile;receiptSha256=(Get-QiDigest $receiptFile);remove=@($remove.ToArray());preserve=@($keep.ToArray());loaderKeptForOtherMods=$shared;createdDirectories=@($receipt.createdDirectories);gameProfilesAccessed=$false;songsAndCacheRemoved=$false}
}
function Invoke-QiUninstall([object]$Plan){
 Assert-QiClosed $Plan.gameRoot;$fresh=New-QiUninstallPlan $Plan.gameRoot
 if($fresh.receiptSha256 -ne $Plan.receiptSha256 -or ($fresh.remove.relative -join '|') -ne ($Plan.remove.relative -join '|')){throw 'Files changed since uninstall review.'}
 foreach($file in $Plan.remove){$path=Get-QiChild $Plan.gameRoot $file.relative;if((Get-QiDigest $path) -ne $file.sha256){throw 'Owned file changed; uninstall stopped.'};Remove-Item -LiteralPath $path -Force}
 # Keep a receipt if any modified or shared file was deliberately preserved.
 if($Plan.preserve.Count -eq 0 -and (Get-QiDigest $Plan.receipt) -eq $Plan.receiptSha256){Remove-Item -LiteralPath $Plan.receipt -Force}
 foreach($dir in @($Plan.createdDirectories)|Sort-Object Length -Descending){$absolute=[IO.Path]::GetFullPath($dir);if(!$absolute.StartsWith($Plan.gameRoot+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Receipt directory escaped root.'};Assert-QiNoLinks $absolute;if([IO.Directory]::Exists($absolute) -and @([IO.Directory]::EnumerateFileSystemEntries($absolute)).Count -eq 0){Remove-Item -LiteralPath $absolute -Force}}
 [pscustomobject]@{result='OWNED_UNMODIFIED_FILES_REMOVED';removed=$Plan.remove.Count;preserved=$Plan.preserve.Count;loaderKeptForOtherMods=$Plan.loaderKeptForOtherMods;programBytesUnchanged=$true;profilesAccessed=$false;songsAndNativeCacheRemoved=$false;gameLaunched=$false}
}
Export-ModuleMember -Function New-QiInstallPlan,Invoke-QiInstall,New-QiUpgradePlan,Invoke-QiUpgrade,New-QiUninstallPlan,Invoke-QiUninstall,Assert-QiProgram,Assert-QiClosed,Assert-QiNoLinks,Find-QiSongsRoot,Receive-QiLoaderArchive,Get-QiDigest
