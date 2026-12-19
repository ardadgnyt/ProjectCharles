param([string]$Zig="zig")
$ErrorActionPreference='Stop'
Set-Location (Join-Path $PSScriptRoot '..')
& $Zig c++ -target x86_64-windows-gnu -shared -Os -fno-exceptions -fno-rtti -s setup/ExplorerMenu.cpp -lshlwapi -lole32 -luuid -o app/system/CharlesExplorer.dll
if($LASTEXITCODE){throw 'Explorer extension build failed'}
