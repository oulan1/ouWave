$ErrorActionPreference = "Stop"

$repo = "oulan1/ouWave"
$apiUrl = "https://api.github.com/repos/$repo/releases/latest"

Write-Host "ouWave updater -> checking $repo..." -ForegroundColor Magenta
$release = Invoke-RestMethod -Uri $apiUrl -Headers @{ "Accept" = "application/vnd.github+json"; "User-Agent" = "ouWave-Updater" }
$tag = $release.tag_name
$asset = $release.assets | Where-Object { $_.name -like "*.zip" } | Select-Object -First 1

if (-not $asset) {
  throw "No .zip asset found in release $tag"
}

# Auto-detect existing ouWave unpacked folder
$candidates = @(
  "$env:USERPROFILE\.gemini\antigravity\scratch\ouWave\dist",
  "$env:USERPROFILE\Extensions\ouWave",
  "$env:LOCALAPPDATA\ouWave"
)
$target = $candidates | Where-Object { Test-Path (Join-Path $_ "manifest.json") } | Select-Object -First 1
if (-not $target) {
  $target = "$env:LOCALAPPDATA\ouWave"
}

Write-Host "Installing $tag into: $target" -ForegroundColor Cyan

$tmpZip = Join-Path $env:TEMP "ouWave-$tag.zip"
$tmpExtract = Join-Path $env:TEMP "ouWave-extract-$tag"

if (Test-Path $tmpExtract) { Remove-Item $tmpExtract -Recurse -Force }
Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $tmpZip -UseBasicParsing
Expand-Archive -Path $tmpZip -DestinationPath $tmpExtract -Force

New-Item -ItemType Directory -Path $target -Force | Out-Null
Copy-Item -Path (Join-Path $tmpExtract "*") -Destination $target -Recurse -Force

Remove-Item $tmpZip -Force -ErrorAction SilentlyContinue
Remove-Item $tmpExtract -Recurse -Force -ErrorAction SilentlyContinue

Write-Host ""
Write-Host "OK! ouWave updated to $tag in $target" -ForegroundColor Green

try {
  $browserMap = @{
    "chrome" = "chrome://extensions"
    "brave"  = "brave://extensions"
    "msedge" = "edge://extensions"
    "opera"  = "opera://extensions"
  }
  $opened = $false
  foreach ($name in @("chrome", "brave", "msedge", "opera")) {
    $proc = Get-Process -Name $name -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($proc -and $proc.Path) {
      Start-Process -FilePath $proc.Path -ArgumentList $browserMap[$name]
      $opened = $true
      break
    }
  }
  if (-not $opened) {
    Start-Process "chrome.exe" "chrome://extensions"
  }
  Write-Host "Opened extensions page. Click Reload on ouWave." -ForegroundColor Yellow
} catch {
  Write-Host "Open chrome://extensions and click Reload on ouWave." -ForegroundColor Yellow
}
