# Erklärvideo als echte Aufnahme. Aufruf: film-aufnehmen.ps1 -Lied <mp3> -Lied2 <mp3> -Ordner <filmordner>
# Erwartet <filmordner>\stimme\s01.mp3 … und dauern.json (test-out\stimme\sprechen.mjs).
param([string]$Lied, [string]$Ordner, [string]$Lied2 = '')
$ErrorActionPreference = 'Stop'
$projekt = Split-Path (Split-Path $PSScriptRoot)
$o = ($Ordner -replace '\\', '/').TrimEnd('/') + '/'
Remove-Item -Recurse -Force (Join-Path $Ordner 'bilder') -ErrorAction SilentlyContinue
$dauern = Get-Content (Join-Path $Ordner 'stimme\dauern.json') -Raw -Encoding utf8
$woerter = Get-Content (Join-Path $Ordner 'stimme\woerter.json') -Raw -Encoding utf8
$film = @{ lied = ($Lied -replace '\\', '/'); lied2 = ($Lied2 -replace '\\', '/'); ordner = $o } | ConvertTo-Json -Compress
$kopf = "window.__film = Object.assign($film, { dauern: $dauern, woerter: $woerter });`n"
$skript = Join-Path $Ordner 'film-lauf.js'
[IO.File]::WriteAllText($skript, $kopf + [IO.File]::ReadAllText((Join-Path $projekt 'test\film.js')))
Push-Location $projekt
$p = Start-Process node_modules\electron\dist\electron.exe -ArgumentList '.', '--test-video=1', '--test-film=1', "--test-js=$skript", '--test-ende=1' -PassThru -NoNewWindow -RedirectStandardOutput (Join-Path $Ordner 'lauf.txt') -RedirectStandardError (Join-Path $Ordner 'fehler.txt')
$p | Wait-Process -Timeout 900
Pop-Location
Get-Content (Join-Path $Ordner 'lauf.txt') -Encoding utf8
Select-String (Join-Path $Ordner 'fehler.txt') -Pattern 'TESTFEHLER|Uncaught' | Select-Object -First 5
