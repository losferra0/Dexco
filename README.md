# Dexco

**Dexco turns your Windows PC into a console.** It's a full-screen, controller-first launcher that brings
all your games together in one place: Steam, Epic Games, EA app, Ubisoft Connect and Xbox. You open a game,
press the Xbox button, and get an in-game menu, as you would on a real console.

> Dexco is **vibe coded**: it was built by describing features to an AI and iterating on the result.
> It's a work in progress, and **new updates are coming soon**.

![Home](screenshots/home.png)

## Features

### One library for every store
- Finds installed games from **Steam, Epic, EA, Ubisoft and Xbox** on its own, with no sign-in needed.
- Any other game can be added by hand from its .exe, with command-line arguments if it needs them (Settings › Library).
- Shows the Steam games you own but haven't installed. One click installs them.
- Downloads covers, logos and artwork for each game, and colors the whole interface to match the game you've selected.
- Filters (All, Installed, Favorites, each store) and sorting (A–Z, Recently played, Most played, Most achievements, Completion). Change the sort with LT/RT.
- Shows play time, last played and achievement progress for every game.

![Library](screenshots/library.png)
![Game page](screenshots/game.png)

### Made for the controller
- Every screen works with an Xbox, PlayStation or Switch controller, as well as keyboard and mouse. On-screen button hints match the controller you're using.
- Opens full screen and starts with Windows if you want, like turning on a console.
- A start-up animation plays when Dexco opens.
- Dexco also has an icon next to the clock (behind the taskbar's arrow): click it to open Dexco again when it's minimized.
- Interface sounds, interface size, animations and themes are all adjustable.

### In-game overlay
Press the **Xbox button** (or Alt+Shift+G) while playing:
- Resume, change the game's volume, browse achievements, save a clip or a screenshot (with Clip or Medal installed), go back to the library, or close the game.
- **The game keeps running while the overlay is open.** Going back to the library pauses it (the story doesn't move on, and your controller moves only Dexco) and mutes it, as on a console. Games with anti-cheat are never paused.
- **Close game** asks the game to quit first, so it can save, and forces it only if it doesn't respond.

![Overlay](screenshots/overlay.png)

### Marketplace: features you choose
Settings › Marketplace lists optional features made by Dexco, marked **Verified**. They are off until you install
them, Dexco tells you what each one does with your PC first, and you can remove them at any time. They aren't in the
installer: Dexco downloads one from this repository (`app/extensions`) when you install it, checks that it is exactly
the one made for your version, and deletes it when you remove it. Clips you saved stay. Only features made by Dexco can
carry the badge: community themes and integrations can't. **Show** at the top narrows the list to
themes or extensions.

**Dexco 3D**, a theme
- Black and red, with raised buttons lit like the logo: launcher, in-game menu and notifications.

**Clip**
- Saves the last 30 seconds, 1 minute or 2 minutes of play with a key (Alt+F8), the controller's Share button (Xbox Series, DualShock 4, DualSense) or from the in-game overlay.
- Records only the game's window, up to 1080p at 60 fps, with the game, Discord and your microphone on separate audio tracks.
- Every game's page shows its clips. Watch them, shorten them from the start or the end, and keep only the audio tracks you want. The original stays as it was.
- Plays the selected game's clips as a screensaver after 10 minutes idle.

**Medal**, if you prefer that app: save clips with Medal from the in-game overlay, and watch them on the game's page. Needs Medal installed.

**Break reminder** tells you how long you've been playing, over the game.

**Desktop without the controller**: turn the controller off (or put it on its dock) and Dexco makes way for the Windows desktop; turn it on again and Dexco comes back, ready to play. Works with Xbox controllers and with any Bluetooth one.

**Epic achievements** shows the achievements of your Epic games and, if you sign in, the ones you have unlocked.

### Notifications over your game
- **Achievement unlocked** pop-ups in the game's colors (Steam, and Epic with Epic achievements installed).
- **Break reminders** after a set play time, with Break reminder installed.

![Notifications](screenshots/notifications.png)

### Moonlight / Sunshine
Add Dexco as an app in Sunshine and launch it from Moonlight on your TV, phone or tablet. The start-up
animation waits until Moonlight has finished connecting, so you actually see it.

### Languages
English (default), Italiano, Deutsch and Français. Change the language in Settings › General.

![Settings](screenshots/settings.png)

## Themes & integrations

Anyone can make themes and integrations for Dexco and share them as plain folders. A theme restyles the interface;
an integration is a small sandboxed script that can add games, show notifications or add a web panel, and asks for
each permission before it runs. Dexco also has an optional local endpoint that other programs on your PC can use to
show notifications. Everything is off until you turn it on in Settings › Community.
See the [guide](docs/community.md) to make or install one.

## Install

Download the latest installer from the [Releases page](https://github.com/losferra0/Dexco/releases/latest):

- **`Dexco-x.y.z-Setup.exe`**: recommended. **Updates itself.**
- **`Dexco-x.y.z-Setup.msi`**: for those who prefer MSI. Doesn't update itself: Dexco tells you when there's a new version and opens the download page.

The installers aren't code-signed yet, so Windows SmartScreen may warn you. Choose *More info › Run anyway*.

### Updates
When Dexco starts, it checks for a new version. If there is one, it shows what's new and asks before
installing. To check by hand, use Settings › About › Check for updates.

## Build from source

Requirements: Windows 10/11, Node.js 20+.

```powershell
cd app
npm install
npm start          # run in development
npm run smoke      # quick self-test
npm run dist       # build the installers into dist/
```

Each of these first compiles the small native helper (`app/src/main/native/glhelper.cs`) with the C# compiler
that ships with Windows. The helper handles muting, focus, pausing and closing games.

## Privacy

Dexco doesn't collect data about you and has no analytics. It reads your game libraries from your PC.
It connects to these services, and sends them only what each one needs:

- **Steam** (store.steampowered.com, api.steampowered.com, Steam's image servers): game names and IDs, to find covers, logos and artwork.
- **GitHub** (github.com, raw.githubusercontent.com): checks for a new version of Dexco when it starts, and downloads what you install from the Marketplace.
- **Epic Games**: only with Epic achievements installed from the Marketplace, to get your Epic games' achievements.
  If you also sign in (Settings › Accounts), you do it on Epic's own page, and the token is stored encrypted on your PC
  (Windows DPAPI). Sign out in the same place; removing the feature signs you out too.

Clips stay on your PC, in Videos\Dexco. While a game runs, Clip keeps its last seconds in memory only, and writes them
to disk when you ask for a clip. Nothing is recorded until you install it from Settings › Marketplace.

Themes and integrations add no connections of Dexco's own. An integration you turn on can contact only the domains
it declares, which Dexco shows you before you enable it; a web panel loads the site the integration declares.
The optional local notification endpoint listens only on 127.0.0.1 (your own PC), needs a token and is off by default.

## License

[MIT](LICENSE)

The screenshots are test images made with sample data. Game names and artwork shown in them belong to their
respective owners and aren't covered by the MIT license.
