# Screen-pet

A pet that sits on your desktop and wears the looks you add. Windows, macOS and Linux.

## Get it

Download the installer for your computer from the latest release:

- Windows: `Screen-pet-Setup.exe`
- Mac with Apple silicon (M1 and newer): `Screen-pet-arm64.dmg`; Intel Mac: `Screen-pet-x64.dmg`
- Linux: `Screen-pet-linux.AppImage` (any distribution), `.deb` (Ubuntu, Debian) or `.rpm` (Fedora)

### Install on Windows

1. Download `Screen-pet-Setup.exe` and open it.
2. Windows may say **Windows protected your PC**. The app is safe, it just isn't signed with a paid certificate yet. Click **More info**:

   ![Windows protected your PC: click More info](docs/install-1-more-info.png)

3. Then click **Run anyway**:

   ![Click Run anyway](docs/install-2-run-anyway.png)

4. Screen-pet installs by itself and starts. To open it any time: click the small **arrow** in the taskbar next to the clock (it shows the hidden icons), click the **paw** icon, then **Manage looks...**:

   ![Taskbar up arrow, then the paw icon, then Manage looks](docs/install-3-open-manage-looks.png)

5. The Screen-pet window opens. Paste the looks link you were given into the link box and click **Get looks** (if you copied the link before opening Screen-pet, it is already filled in):

   ![Paste the looks link and click Get looks](docs/install-4-get-looks.png)

6. Your looks appear in the window and the pet shows at the bottom right of your screen. Drag it anywhere; right-click it for the same menu.

#### Windows says "Smart App Control blocked an app that may be unsafe" (only an Okay button)

Smart App Control is a Windows 11 setting that blocks every app without a paid signature, and it cannot make an exception for one app. The only way to install Screen-pet is to turn it off. That is your choice: the computer keeps its antivirus (Microsoft Defender, or Bitdefender, Kaspersky and the like), which still scans everything; you only lose the extra block on unsigned apps.

1. Press the Start button, type **Smart App Control** and open **Smart App Control settings** (or Start › Settings › Privacy & security › Windows Security › App & browser control › Smart App Control settings).
2. Choose **Off**, and click **Yes** if Windows asks.
3. Open `Screen-pet-Setup.exe` again. If it says **Windows protected your PC**, click **More info › Run anyway** (steps 2 and 3 above).
4. Keep an antivirus on: Windows Security › Virus & threat protection should say no action needed, or show your Bitdefender / Kaspersky.

Turning it back on later: up-to-date Windows 11 (24H2 / 25H2) lets you switch it back on from the same page. On older versions it could only come back after resetting Windows, so update Windows first if you want to keep that option.

### Install on a Mac

Open the `.dmg` and drag Screen-pet to Applications. The first time, right-click the app and choose **Open**, then **Open** again (or System Settings › Privacy & Security › **Open Anyway**).

### Install on Linux

The `.AppImage` runs on any distribution: make it executable (right-click › Properties › Allow executing, or `chmod +x Screen-pet-linux.AppImage`) and open it. Or install the `.deb` (Ubuntu, Debian) or `.rpm` (Fedora).

## Add looks

Right-click the pet (or its tray / menu bar icon) and choose **Manage looks**.

- **Add pictures**: each picture becomes a look. A plain bright green (#00FF00) background is cut out.
- **Split a sheet**: one picture with several looks on a bright green background. Either each row is one look in 4 poses (its Move plays them in order), or each figure is its own look.
- **Get looks from a link**: paste a share link to a looks file (Google Drive "anyone with the link", or any direct link). It adds every look you don't have yet, at full quality, and remembers the link: **Update from link** later adds only the new ones.
- **Import a looks file**: a looks file exported from Personal ClickUp Manager (Ranky › My own › Export my looks) brings its looks, saved lists and switch and move settings.

## Use it

- Drag the pet anywhere; it stays there.
- Double-click: it plays its Move.
- Right-click: pick a look, switch looks every few minutes, how often and how fast Moves play, size, start with your computer, hide, quit.
- **Pose**: Changing plays a look's 4 poses during its Move; Static keeps one pose and nothing moves.
- **Timer**: right-click › Timer, or the Timer & reminders tab. A countdown shows under the pet; when it ends the pet moves, says so in a bubble, and your computer shows a notification.
- **Reminders**: once, every day or on weekdays (Mon-Fri), at the hour and minute you pick.
- In Manage looks, tick **Switch** on the looks that take turns (none ticked: all of them), or pick a saved list. A look with 4 poses can stay on one pose.

Everything stays on your computer. No account; the internet is used only when you get looks from a link.

It is made to be light: the pet window holds only the look it wears, poses change from a timer instead of an endless animation, and it uses about 150 MB of memory and 1-3% of one CPU core.

## Build

```
npm install
npm start          # run it
npm run dist       # Windows installer (dist:mac, dist:linux for the others)
```

Pushing a tag `vX.Y.Z` builds all three systems on GitHub Actions and attaches the installers to that release.
