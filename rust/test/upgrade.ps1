# On a throwaway Windows (GitHub's): installs version 0.1.2, saves a look, installs the new one over it, checks and
# uninstalls. It closes Screen-pet, so it never runs on a person's computer.   test/upgrade.ps1 <old setup> <new setup>
param($Old, $New)
$ErrorActionPreference = "Stop"
if (-not $env:GITHUB_ACTIONS) { throw "only on a throwaway computer" }
function Check($what, $ok) { if (-not $ok) { throw "not right: $what" }; "ok  $what" }
# -Wait would also wait for the pet that the installer starts
function Setup($file) { $p = Start-Process $file "/S" -PassThru; if (-not $p.WaitForExit(120000)) { throw "$file didn't end" }; if ($p.ExitCode) { throw "$file ended with $($p.ExitCode)" } }
$dir = "$env:LOCALAPPDATA\Programs\screen-pet"; $data = "$env:APPDATA\Screen-pet"; $run = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"
$un = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall"
try { Setup $Old } catch { "    the old installer: $_; once more"; Setup $Old }
Check "0.1.2 is installed" (Test-Path "$dir\resources\app.asar")
Get-Process Screen-pet -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep 2
New-Item -ItemType Directory -Force $data | Out-Null
$png = [Convert]::ToBase64String([IO.File]::ReadAllBytes("$PSScriptRoot\..\..\src\icon.png"))
$json = '{"list":[{"name":"Mine","src":"data:image/png;base64,' + $png + '"}],"pick":0,"size":"large"}'
[IO.File]::WriteAllText("$data\screen-pet.json", $json)
if (-not (Test-Path $run)) { New-Item $run -Force | Out-Null }
Set-ItemProperty $run "electron.app.Screen-pet" "`"$dir\Screen-pet.exe`""
Setup $New; Start-Sleep 4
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
# on the real screen, with the real pointer
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -Name U -Namespace T -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern System.IntPtr FindWindow(string c,string t); [DllImport("user32.dll")] public static extern bool IsWindowVisible(System.IntPtr h); [DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f,int x,int y,uint d,System.IntPtr e);'
[void][T.U]::SetProcessDPIAware()
New-Item -ItemType Directory -Force shots | Out-Null
$b = [Windows.Forms.Screen]::PrimaryScreen.Bounds; $w = [Windows.Forms.Screen]::PrimaryScreen.WorkingArea
function Photo($name) { $i = New-Object Drawing.Bitmap $b.Width, $b.Height; $g = [Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($b.Location, [Drawing.Point]::Empty, $b.Size); $g.Dispose(); $i.Save("$PWD\shots\$name.png"); $i }
function Mouse($x, $y, $what = 0) { [void][T.U]::SetCursorPos($x, $y); Start-Sleep -Milliseconds 80; if ($what) { [T.U]::mouse_event($what, 0, 0, 0, [IntPtr]::Zero); Start-Sleep -Milliseconds 80 } }
$x = $w.Right - 149; $y = $w.Bottom - 38
$a = Photo "desktop"
Mouse $x ($y - 90) 2; foreach ($d in 20, 100, 200, 300) { Mouse ($x - $d) ($y - 90 - $d) }; Mouse ($x - 300) ($y - 390) 4; Start-Sleep 1
$c = Photo "desktop-dragged"
$n = 0; for ($i = -80; $i -le 80; $i += 4) { for ($j = 10; $j -le 180; $j += 4) { if ($a.GetPixel($x + $i, $y - $j) -ne $c.GetPixel($x + $i, $y - $j)) { $n++ } } }
Check "the pet is on the screen and a real mouse drags it ($n points changed)" ($n -gt 300)
$foot = (Get-Content "$data\pet.json" -Raw | ConvertFrom-Json).foot
Check "it stands where it was dropped: $foot" ($foot[0] -eq $x - 300 -and $foot[1] -eq $y - 300)
Mouse ($x - 300) ($y - 390) 8; Mouse ($x - 300) ($y - 390) 16; Start-Sleep 1; [void](Photo "desktop-menu")
[Windows.Forms.SendKeys]::SendWait("{ESC}"); Start-Sleep 1
Start-Process "$dir\Screen-pet.exe"; Start-Sleep 6; [void](Photo "desktop-manage")
Check "opening it again shows the Manage window" ([T.U]::IsWindowVisible([T.U]::FindWindow([NullString]::Value, "Screen-pet looks")))
Setup $New; Start-Sleep 3
Check "installing it again" ((@(Get-Process Screen-pet).Count -eq 1) -and (Get-ItemProperty $run)."Screen-pet")
Start-Process "$dir\Uninstall.exe" "/S" -Wait; Start-Sleep 4
Check "uninstalled, the looks stay" (-not (Test-Path "$dir\Screen-pet.exe") -and (Test-Path "$data\looks.jsonl") -and -not (Test-Path "$un\Screen-pet") -and -not (Get-ItemProperty $run)."Screen-pet")
