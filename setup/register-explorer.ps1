param([ValidateSet('install','remove')][string]$Action='install')
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$clsid='{4572FA08-9704-4C67-A077-91BBBBA147C9}'
$pkg='HzPederPan.ProjectCharles.Explorer'
$dll=Join-Path $root 'app\system\CharlesExplorer.dll'
$exe=Join-Path $root 'Charles.exe'
$classes=[Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Software\Classes')
$menus=@('*\shell\ProjectCharles','Directory\shell\ProjectCharles')
function Clear-CharlesMenu {
  foreach($k in $menus){$classes.DeleteSubKeyTree($k,$false)}
  $classes.DeleteSubKeyTree("CLSID\$clsid",$false)
}
if($Action -eq 'remove'){
  if($classes.OpenSubKey("CLSID\$clsid\InprocServer32")){
    if($classes.OpenSubKey("CLSID\$clsid\InprocServer32").GetValue('') -ne $dll){'removed';exit 0}
  }
  Clear-CharlesMenu
  Get-AppxPackage -Name $pkg | Where-Object Publisher -eq 'CN=HzPederPan' | Remove-AppxPackage
  'removed'
  exit 0
}
if(!(Test-Path -LiteralPath $dll) -or !(Test-Path -LiteralPath $exe)){throw 'Incomplete Charles installation.'}
# Try package identity without changing certificate trust, Windows policy or Developer Mode.
if([Environment]::OSVersion.Version.Build -ge 22000){
  try{
    $msix=Join-Path $PSScriptRoot 'CharlesExplorer.msix'
    if(Test-Path -LiteralPath $msix){
      Add-AppxPackage -Path $msix -ExternalLocation $root
    } else {
      Add-AppxPackage -Register (Join-Path $PSScriptRoot 'AppxManifest.xml') -ExternalLocation $root
    }
    $registered=Get-AppxPackage -Name $pkg | Where-Object { $_.Publisher -eq 'CN=HzPederPan' -and $_.Status -eq 'Ok' }
    if(!$registered){throw 'Windows did not register the Explorer package.'}
    Clear-CharlesMenu
    'modern'
    exit 0
  } catch { Write-Verbose $_ }
}
# On systems without package identity keep the same four commands in the classic menu.
$server=$classes.CreateSubKey("CLSID\$clsid\InprocServer32")
$server.SetValue('',$dll)
$server.SetValue('ThreadingModel','Apartment')
$server.Close()
foreach($k in $menus){
  $menu=$classes.CreateSubKey($k)
  $titles=@{tr='Charles ile';en='With Charles';de='Mit Charles';es='Con Charles';fr='Avec Charles';zh=([string][char]0x4f7f+[char]0x7528+' Charles')}
  $title=$titles[[Globalization.CultureInfo]::CurrentUICulture.TwoLetterISOLanguageName]
  if(!$title){$title=$titles.en}
  $menu.SetValue('MUIVerb',$title)
  $menu.SetValue('ExplorerCommandHandler',$clsid)
  $menu.SetValue('Icon',$exe)
  $menu.SetValue('MultiSelectModel','Player')
  if($menu.GetValue('ExplorerCommandHandler') -ne $clsid){throw 'Windows Explorer command registration failed.'}
  $menu.Close()
}
'classic'
