$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$branches = @(
  'SOFTWARE\Microsoft\Speech_OneCore\Voices\Tokens',
  'SOFTWARE\Microsoft\Speech\Voices\Tokens'
)

function Get-LanguagePattern([string]$lang) {
  if ($lang -eq 'en') { return '(^|;)0?409(;|$)|(^|;)0?809(;|$)|(^|;)0?[cC]09(;|$)|(^|;)1009(;|$)' }
  return '(^|;)0?41[fF](;|$)'
}

function Get-MatchingVoices([string]$lang) {
  $pattern = Get-LanguagePattern $lang
  $seen = @{}
  $out = @()
  foreach ($branch in $branches) {
    foreach ($entry in Get-ChildItem -LiteralPath ('HKLM:\' + $branch) -ErrorAction SilentlyContinue) {
      $attributes = Get-ItemProperty -LiteralPath ($entry.PSPath + '\Attributes') -ErrorAction SilentlyContinue
      if (-not $attributes -or -not ($attributes.Language -match $pattern)) { continue }
      $props = Get-ItemProperty -LiteralPath $entry.PSPath -ErrorAction SilentlyContinue
      $displayName = [string]($attributes.Name)
      if (-not $displayName) { $displayName = [string]($props.'(default)') }
      if (-not $displayName) { $displayName = [string]$entry.PSChildName }
      $key = $displayName.Trim().ToLowerInvariant()
      if ($seen.ContainsKey($key)) { continue }
      $seen[$key] = $true
      $out += [pscustomobject]@{
        Name = $displayName.Trim()
        Id   = 'HKEY_LOCAL_MACHINE\' + $branch + '\' + $entry.PSChildName
      }
    }
  }
  return $out
}

if (Get-Variable -Name listLanguage -Scope Script -ErrorAction SilentlyContinue) {
  $voices = Get-MatchingVoices ([string]$listLanguage)
  foreach ($v in $voices) { Write-Output $v.Name }
  exit 0
}

$payload = [Console]::In.ReadToEnd() | ConvertFrom-Json
$lang = if ($payload.language -eq 'en') { 'en' } else { 'tr' }
$requestedName = if ($payload.name) { ([string]$payload.name).Trim() } else { '' }
$matches = Get-MatchingVoices $lang
if (-not $matches -or $matches.Count -eq 0) {
  throw 'Selected Windows speech language is not installed.'
}
$chosen = $null
if ($requestedName) {
  $chosen = $matches | Where-Object { $_.Name -ieq $requestedName } | Select-Object -First 1
  if (-not $chosen) {
    $chosen = $matches | Where-Object { $_.Name -like ('*' + $requestedName + '*') } | Select-Object -First 1
  }
}
if (-not $chosen) { $chosen = $matches[0] }

$speaker = New-Object -ComObject SAPI.SpVoice
$token = New-Object -ComObject SAPI.SpObjectToken
$token.SetId($chosen.Id)
try {
  $speaker.Voice = $token
  $speaker.Speak([string]$payload.text, 16) | Out-Null
} finally {
  [void][System.Runtime.InteropServices.Marshal]::FinalReleaseComObject($speaker)
  [void][System.Runtime.InteropServices.Marshal]::FinalReleaseComObject($token)
}
