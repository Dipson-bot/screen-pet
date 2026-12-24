# On a throwaway Windows (GitHub's): installs version 0.1.2, saves a look, installs the new one over it, checks and
# uninstalls. It closes Screen-pet, so it never runs on a person's computer.   test/upgrade.ps1 <old setup> <new setup>
param($Old, $New)
$ErrorActionPreference = "Stop"
if (-not $env:GITHUB_ACTIONS) { throw "only on a throwaway computer" }
function Check($what, $ok) { if (-not $ok) { throw "not right: $what" }; "ok  $what" }
$dir = "$env:LOCALAPPDATA\Programs\screen-pet"; $data = "$env:APPDATA\Screen-pet"; $run = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"
$un = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall"
Start-Process $Old "/S" -Wait
Check "0.1.2 is installed" (Test-Path "$dir\resources\app.asar")
Get-Process Screen-pet -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep 2
New-Item -ItemType Directory -Force $data | Out-Null
$png = [Convert]::ToBase64String([IO.File]::ReadAllBytes("$PSScriptRoot\..\..\src\icon.png"))
$json = '{"list":[{"name":"Mine","src":"data:image/png;base64,' + $png + '"}],"pick":0,"size":"large"}'
[IO.File]::WriteAllText("$data\screen-pet.json", $json)
if (-not (Test-Path $run)) { New-Item $run -Force | Out-Null }
Set-ItemProperty $run "electron.app.Screen-pet" "`"$dir\Screen-pet.exe`""
Start-Process $New "/S" -Wait; Start-Sleep 4
Check "the new one is in its place" ((Get-Item "$dir\Screen-pet.exe").Length -lt 10MB)
Check "nothing of the old one is left" (((Get-ChildItem $dir).Name | Sort-Object) -join "," -eq "icon.ico,Screen-pet.exe,Uninstall.exe")
Check "it is listed once" (@(Get-ChildItem $un | Where-Object { $_.GetValue("DisplayName") -like "Screen-pet*" }).Count -eq 1)
Check "starts with Windows as before" ((Get-ItemProperty $run)."Screen-pet" -and -not (Get-ItemProperty $run)."electron.app.Screen-pet")
Check "in the Start menu and on the desktop" ((Test-Path "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Screen-pet.lnk") -and (Test-Path ([Environment]::GetFolderPath("Desktop") + "\Screen-pet.lnk")))
$p = Get-Process Screen-pet
Check "it runs" (@($p).Count -eq 1)
Check "the look came along" ((Get-Content "$data\looks.jsonl" -Raw) -match '"Mine"')
Check "the old file is still there" ((Get-Content "$data\screen-pet.json" -Raw) -eq $json)
"    {0:n0} MB of memory" -f ($p.WorkingSet64 / 1MB)
Start-Process $New "/S" -Wait; Start-Sleep 3
Check "installing it again" ((@(Get-Process Screen-pet).Count -eq 1) -and (Get-ItemProperty $run)."Screen-pet")
Start-Process "$dir\Uninstall.exe" "/S" -Wait; Start-Sleep 4
Check "uninstalled, the looks stay" (-not (Test-Path "$dir\Screen-pet.exe") -and (Test-Path "$data\looks.jsonl") -and -not (Test-Path "$un\Screen-pet") -and -not (Get-ItemProperty $run)."Screen-pet")
