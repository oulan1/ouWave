$ErrorActionPreference = "Stop"

try {
  [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
  $OutputEncoding = [System.Text.Encoding]::UTF8
} catch {}

try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
} catch {}

$repo = "oulan1/ouWave"
$apiUrl = "https://api.github.com/repos/$repo/releases/latest"

function Pause-IfInteractive {
  if ($env:OUWAVE_UPDATER_NO_PAUSE -ne "1") {
    Write-Host ""
    Read-Host "Нажмите Enter, чтобы закрыть окно"
  }
}

function Test-OuWaveDir($dir) {
  $manifestPath = Join-Path $dir "manifest.json"
  if (-not (Test-Path $manifestPath)) { return $false }
  try {
    $raw = Get-Content -Path $manifestPath -Raw -Encoding UTF8
    return $raw -match '"ouWave"'
  } catch {
    return $false
  }
}

try {
  Write-Host ""
  Write-Host "========================================" -ForegroundColor Magenta
  Write-Host "         Обновление ouWave              " -ForegroundColor Magenta
  Write-Host "========================================" -ForegroundColor Magenta
  Write-Host ""
  Write-Host "[1/4] Проверяю последний релиз на GitHub ($repo)..." -ForegroundColor Cyan

  $release = Invoke-RestMethod -Uri $apiUrl -Headers @{
    "Accept" = "application/vnd.github+json"
    "User-Agent" = "ouWave-Updater"
  }
  $tag = $release.tag_name
  $asset = $release.assets | Where-Object { $_.name -like "*.zip" } | Select-Object -First 1

  if (-not $asset) {
    throw "В релизе $tag не найден .zip архив. Проверьте страницу: https://github.com/$repo/releases"
  }

  # Auto-detect existing ouWave unpacked folder across common locations
  $candidates = @(
    "$env:USERPROFILE\.gemini\antigravity\scratch\ouWave\dist",
    "$env:USERPROFILE\Extensions\ouWave",
    "$env:LOCALAPPDATA\ouWave",
    "$env:USERPROFILE\Desktop\ouWave\dist",
    "$env:USERPROFILE\Desktop\ouWave",
    "$env:USERPROFILE\Downloads\ouWave\dist",
    "$env:USERPROFILE\Downloads\ouWave",
    "$env:USERPROFILE\Documents\ouWave"
  )

  $target = $candidates | Where-Object { Test-OuWaveDir $_ } | Select-Object -First 1
  $isNewDir = $false
  if (-not $target) {
    $target = "$env:LOCALAPPDATA\ouWave"
    $isNewDir = $true
  }

  Write-Host "[2/4] Скачиваю $tag ($($asset.name))..." -ForegroundColor Cyan
  $tmpZip = Join-Path $env:TEMP "ouWave-$tag.zip"
  $tmpExtract = Join-Path $env:TEMP "ouWave-extract-$tag"

  if (Test-Path $tmpExtract) { Remove-Item $tmpExtract -Recurse -Force }
  if (Test-Path $tmpZip) { Remove-Item $tmpZip -Force }

  Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $tmpZip -UseBasicParsing

  Write-Host "[3/4] Распаковываю в папку:" -ForegroundColor Cyan
  Write-Host "      $target" -ForegroundColor White
  Expand-Archive -Path $tmpZip -DestinationPath $tmpExtract -Force

  New-Item -ItemType Directory -Path $target -Force | Out-Null
  Copy-Item -Path (Join-Path $tmpExtract "*") -Destination $target -Recurse -Force

  Remove-Item $tmpZip -Force -ErrorAction SilentlyContinue
  Remove-Item $tmpExtract -Recurse -Force -ErrorAction SilentlyContinue

  Write-Host "[4/4] Открываю страницу расширений браузера..." -ForegroundColor Cyan
  try {
    $browserMap = @{
      "chrome" = "chrome://extensions"
      "brave"  = "brave://extensions"
      "msedge" = "edge://extensions"
      "opera"  = "opera://extensions"
    }
    $opened = $false
    foreach ($name in @("chrome", "brave", "msedge", "opera")) {
      $procs = Get-Process -Name $name -ErrorAction SilentlyContinue
      if (-not $procs) { continue }
      $mainProc = $procs | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
      if (-not $mainProc) { $mainProc = $procs | Select-Object -First 1 }
      if ($mainProc -and $mainProc.Path) {
        Start-Process -FilePath $mainProc.Path -ArgumentList @("--new-tab", $browserMap[$name])
        $opened = $true
        break
      }
    }
    if (-not $opened) {
      Start-Process "chrome.exe" @("--new-tab", "chrome://extensions")
    }
    try { Set-Clipboard -Value "chrome://extensions" } catch {}
  } catch {
    Write-Host "      Не удалось открыть браузер автоматически — ссылка chrome://extensions скопирована, вставьте в адресную строку." -ForegroundColor Yellow
  }

  Write-Host ""
  Write-Host "========================================" -ForegroundColor Green
  Write-Host "   ГОТОВО! ouWave обновлён до $tag      " -ForegroundColor Green
  Write-Host "========================================" -ForegroundColor Green
  Write-Host ""
  Write-Host "Папка с расширением:" -ForegroundColor White
  Write-Host "  $target" -ForegroundColor Yellow
  Write-Host ""
  Write-Host "Что делать дальше:" -ForegroundColor White
  if ($isNewDir) {
    Write-Host "  1. В открывшейся вкладке chrome://extensions включите 'Режим разработчика' (справа вверху)."
    Write-Host "  2. Нажмите 'Загрузить распакованное расширение' и выберите папку выше."
    Write-Host "  3. Если старый ouWave был в другой папке — замените файлы там из папки выше и нажмите '↻'."
  } else {
    Write-Host "  1. В открывшейся вкладке chrome://extensions найдите карточку ouWave."
    Write-Host "  2. Нажмите кнопку перезагрузки '↻' на карточке."
    Write-Host "  3. Перейдите на вкладку SoundCloud и нажмите F5."
  }
  Write-Host "  (Если у вас открылась старая версия — значит Chrome загрузил её из другой папки; скопируйте файлы туда.)" -ForegroundColor DarkGray
  Write-Host ""

  if ($env:OUWAVE_UPDATER_NO_PAUSE -ne "1") {
    $ans = Read-Host "Введите 'o' чтобы открыть папку в Проводнике, или просто Enter для выхода"
    if ($ans -match '^[oOоО]$') {
      Start-Process "explorer.exe" $target
    }
  }
} catch {
  Write-Host ""
  Write-Host "ОШИБКА ОБНОВЛЕНИЯ: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host "Вы можете скачать архив вручную: https://github.com/$repo/releases/latest" -ForegroundColor Yellow
  Pause-IfInteractive
}
