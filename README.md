# Dexco

**Dexco turns your Windows PC into a console.** It's a full-screen, controller-first launcher that brings
all your games together in one place: Steam, Epic Games, EA app, Ubisoft Connect and Xbox. You open a game,
press the Xbox button, and get an in-game menu, as you would on a real console.

> Dexco is **vibe coded**: it was built by describing features to an AI and iterating on the result.
> It's a work in progress, and **new updates are coming soon**.

![Home](website/screenshots/home.png)

## Features

### One library for every store
- Finds installed games from **Steam, Epic, EA, Ubisoft and Xbox** on its own, with no sign-in needed.
- Shows the Steam games you own but haven't installed. One click installs them.
- Downloads covers, logos and artwork for each game, and colors the whole interface to match the game you've selected.
- Filters (All, Installed, Favorites, each store) and sorting (A–Z, Recently played, Most played, Most achievements, Completion). Change the sort with LT/RT.
- Shows play time, last played and achievement progress for every game.

![Library](website/screenshots/library.png)
![Game page](website/screenshots/game.png)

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

![Overlay](website/screenshots/overlay.png)

### Notifications over your game
- **Achievement unlocked** pop-ups in the game's colors (Steam and Epic).
- **Break reminders** after a set play time.
- **Discord messages**: who wrote, where, and what they said.

![Notifications](website/screenshots/notifications.png)

### Discord
- Discord opens inside Dexco from the round button on the home screen or from the in-game overlay.
- An unread badge shows on that button and in the overlay.
- For detailed message notifications, see Settings › Accounts › Detailed notifications.

### Moonlight / Sunshine
Add Dexco as an app in Sunshine and launch it from Moonlight on your TV, phone or tablet. The start-up
animation waits until Moonlight has finished connecting, so you actually see it.

### Languages
English (default), Italiano, Deutsch and Français. Change the language in Settings › General.

![Settings](website/screenshots/settings.png)

## Install

Download the latest installer from the [Releases page](https://github.com/losferra0/Dexco/releases/latest):

- **`Dexco-x.y.z-Setup.exe`**: recommended. **Updates itself.**
- **`Dexco-x.y.z-Setup.msi`**: for those who prefer MSI. Doesn't update itself: Dexco tells you when there's a new version and opens the download page.

Starting with the next release, the installers are code-signed (see [Code signing policy](#code-signing-policy)). Earlier installers aren't, so Windows SmartScreen may warn you: choose *More info › Run anyway*.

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

[app/ARCHITECTURE.md](app/ARCHITECTURE.md) explains how it works (in Italian).

## Privacy

Dexco doesn't collect data about you and has no analytics. It reads your game libraries from your PC.
It connects to these services, and sends them only what each one needs:

- **Steam** (store.steampowered.com, api.steampowered.com, Steam's image servers): game names and IDs, to find covers, logos and artwork.
- **GitHub** (github.com): checks for a new version of Dexco when it starts.
- **Epic Games** and **Discord**: only if you sign in to them in Settings › Accounts. You sign in on their own pages,
  and their tokens are stored encrypted on your PC (Windows DPAPI). Sign out in the same place.
- **Medal**: talks to the Medal app on your own PC (localhost), if you have it installed.

## Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org).

The installers are built from this repository's source by [GitHub Actions](.github/workflows/release.yml) and signed only after a manual approval.

- Committers and reviewers: [losferra0](https://github.com/losferra0)
- Approvers: [losferra0](https://github.com/losferra0)

Changes from anyone else (pull requests) are reviewed by a committer before they are merged.
See [Privacy](#privacy) for what Dexco sends over the network.

## License

[MIT](LICENSE)
