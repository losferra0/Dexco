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
- Any other game can be added by hand from its .exe (Settings › Library).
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
- Shows your Medal clips of the selected game as a screensaver after 10 minutes idle.
- Interface sounds, interface size, animations and themes are all adjustable.

### In-game overlay
Press the **Xbox button** (or Alt+Shift+G) while playing:
- Resume, change the game's volume, browse achievements, save a Medal clip or screenshot, open Discord, go back to the library, or close the game.
- **Back to the library pauses the game** (the story doesn't move on) and mutes it, as on a console. This is skipped for games with anti-cheat.
- **Close game** asks the game to quit first, so it can save, and forces it only if it doesn't respond.

![Overlay](screenshots/overlay.png)

### Notifications over your game
- **Achievement unlocked** pop-ups in the game's colors (Steam and Epic).
- **Break reminders** after a set play time.
- **Discord messages**: who wrote, where, and what they said.

![Notifications](screenshots/notifications.png)

### Discord
- Discord opens inside Dexco from the round button on the home screen or from the in-game overlay.
- An unread badge shows on that button and in the overlay.
- For detailed message notifications, see Settings › Accounts › Detailed notifications.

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
- **GitHub** (github.com): checks for a new version of Dexco when it starts.
- **Epic Games** and **Discord**: only if you sign in to them in Settings › Accounts. You sign in on their own pages,
  and their tokens are stored encrypted on your PC (Windows DPAPI). Sign out in the same place.
- **Medal**: talks to the Medal app on your own PC (localhost), if you have it installed.

Themes and integrations add no connections of Dexco's own. An integration you turn on can contact only the domains
it declares, which Dexco shows you before you enable it; a web panel loads the site the integration declares.
The optional local notification endpoint listens only on 127.0.0.1 (your own PC), needs a token and is off by default.

## License

[MIT](LICENSE)

The screenshots are test images made with sample data. Game names and artwork shown in them belong to their
respective owners and aren't covered by the MIT license.
