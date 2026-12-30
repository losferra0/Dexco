# Changelog

## Unreleased

- **Clips with the Share button**: while you play, Share on an Xbox Series controller, or Share/Create on a DualShock 4 or DualSense, saves a clip. It can be turned off in Settings › Clip.
- **More bugs fixed**:
  - PC put to sleep with a game open: the hours asleep no longer count as time played, break reminders no longer pile up when it wakes, and integrations no longer stop with “Not responding”.
  - Quitting Dexco with a game waiting in the library left that game muted in Windows, even the next time you played it.
  - Starting a second game: Cancel while the first one is closing now really cancels.
  - A game that closed just as you went back to it left Dexco on a black screen.
  - “Mute the game in the library” and “Pause the game in the library” now also apply at once to the game that is waiting. So do new break reminder times to the game you are playing.
  - Changing the language with a game waiting no longer hides the bar that takes you back to it.
  - Holding Enter on a game opened its page and started it too.
  - In-game volume: holding left or right could end on the wrong value.
  - Updates: opened together with Windows before the network was ready, Dexco didn't look for updates until the next start.
  - Screensaver: a clip that can't be played left a black screen.
  - Clips: with a picture that hadn't changed for a while (a game minimized or on a still screen) the clip could last many minutes, and Dexco used more and more memory.
  - In-game menu: a clip saved as you closed the menu no longer plays the menu's sound over the game.
  - Marketplace: a theme you remove leaves the list in the settings at once.

## 0.6.0 – 2026-12-30

- **Bugs fixed all over Dexco**:
  - Library: when a list of games was refreshed in the background, the selection jumped to another game.
  - Library: Ubisoft and EA games in a folder with accents or symbols like ™ in its name were missing.
  - Game page: time played and achievements are updated as soon as you come back from the game, and Play no longer waits for the network.
  - Launch: with a game that refuses to close, Dexco no longer starts the second one on top of it. Games you added that need administrator rights now start.
  - Close game: for a game added from a shared folder (Desktop, Downloads…) Dexco closes only that game, not the other programs in the folder.
  - Achievements: old ones no longer show up as just unlocked, and Steam's are in Dexco's language.
  - In-game menu: with “swap A and B” on, it now follows it with every controller.
  - After closing an integration's panel, the keyboard works again.
  - Clips: saving two in a row could make the second one fail.
  - Epic achievements are in Dexco's language, and no longer stay empty for a day when Epic doesn't answer.
  - Updates: if the download fails, Dexco says so.
  - A drive unplugged while Dexco is open, or a full disk, no longer stops it.
- **A filter in the Marketplace**: show everything, only themes or only extensions.
- **Settings with the controller or the keyboard**: left always goes back to the menu on the side and no longer changes the option you are on. To change an option, press A (Enter): left and right pick the value, then A or B (Esc) when you're done. Switches turn on and off with A.
- **The in-game menu no longer pauses the game**: it keeps running underneath. Going to the library still pauses it (Settings › In game).
- Going from a game to the library: a game that took the front back left Dexco without the controller, or sent you back to the game. Dexco now makes sure it stays in front.
- **Desktop without the controller**: Dexco now fades out when the controller turns off or goes on its dock, and fades in when it comes back. If the screen was off, turning on the controller lights it and Dexco opens with the animation it had before. It now works with any Bluetooth controller, PlayStation, Switch and generic ones included, not only with Xbox-compatible ones.
- **Marketplace extensions and themes are no longer in the installer**: Dexco downloads one when you install it, and deletes its files when you remove it. Installing it again downloads it again. What you made with it, like your clips, stays.
- If you update from an earlier version, the ones you use are downloaded on their own the first time Dexco starts.

## 0.5.2 – 2026-12-27

- **New sounds**, made for Dexco: soft, airy tones that all belong to one family. A tiny tick when you move, a fuller, warm sound when you confirm, and a sound of its own for each action: going back, opening and closing a page, a switch turned on or off, a value changed, favorites, a question, an error, a clip or a screenshot saved, something installed or deleted, achievements, messages and reminders.
- The start-up and game launch sounds now follow their animations.
- Good news (a game added, Dexco up to date) no longer plays the error sound.

## 0.5.1 – 2026-12-27

- **Dexco 3D**, a new theme in the Marketplace: black and red, with raised buttons lit like the logo, in the launcher, the in-game menu and the notifications. Installing it puts it on; Settings › Appearance changes it back. Without it Dexco looks the same as before.
- Clips are now recorded at 60 frames per second on any screen. On a 75 Hz screen they came out at about 37.
- Saving a clip no longer leaves a short freeze in the next one.
- In-game menu: with many clips, the tiles no longer overlap.
- The update window no longer cuts the list of changes in the middle of a word.
- With the start-up animation switched off, Dexco could stay on a black window. Fixed.
- Over light game art, the clock, the settings and window buttons, the title and the stats are now easy to read, in every theme. Other art looks the same as before.
- **The logo is now 3D**: red and shaded, on black, in the icon and in the start-up animation. The space on its left and on its right is the same.

## 0.5.0 – 2026-12-27

- **Marketplace** (Settings › Marketplace): optional features made by Dexco, marked as verified. Install only the ones you want, and remove them at any time.
- **Clip**, new: saves the last 30 seconds, 1 minute or 2 minutes of play with Alt+F8 or from the overlay, with the game, Discord and your microphone on separate audio tracks.
- **A Clip tab on every game's page**: watch your clips, shorten them from the start or the end, choose which audio tracks to keep, and save a copy.
- **Medal, Break reminder, Desktop without the controller and Epic achievements** are now optional features too. If you update from an earlier version, the ones you were using stay on. On a new install they start off.
- Removing Epic achievements also signs you out of Epic, and Dexco stops contacting Epic.
- New animations: a clip opens out of its tile and goes back into it, and the Marketplace shows where a feature's options are once it's installed. "Reduced" animations are respected.
- The logo is now centered, with the same margin on both sides.

## 0.4.1 – 2026-12-27

- **New logo**: a row of game covers that together make the D of Dexco. The icon and the start-up animation both use it.
- **Dexco in the notification area**: an icon next to the clock (behind the taskbar's arrow) opens Dexco again when it is minimized, or the in-game menu while you play. Right-click it to open or quit.

## 0.4.0 – 2026-12-27

- **Put the controller down, get the desktop**: when the controller disconnects (for example on its charging dock) Dexco makes way for the Windows desktop, and when it reconnects Dexco comes back to the front with a short animation. A game you are playing is left alone. Can be turned off in Settings › Controller.
- **Games get the focus when they start**: Dexco now waits for the game's real window, even when it opens long after the game's own launcher or splash screen, and brings it to the front. No more Alt+Tab.
- Running games are detected faster, without PowerShell.
- **The controller no longer moves the game under the overlay**: the game is paused while the overlay is open (Settings › In game). Games with anti-cheat are never paused, so they can still read the controller.
- Closing the overlay always gives the focus back to the game, and reopening it quickly no longer makes it disappear.
- If the anti-cheat check can't finish, the game is treated as having one and is not paused.
- **Steam games you own but haven't installed are back** in the library with the newest Steam client, which stores its app list in a new place.
- **Cover size** (Settings › Appearance) works again, in the home row and in the library.
- The spinner shown while a game starts turns again.
- Some texts that stayed in Italian are now translated: the overlay's "Close game?" question, the game count on the home, the Epic sign-in window.
- **A game is no longer left paused if Dexco crashes** while the game is paused: the game resumes by itself.
- Closing Dexco now always quits it. Once the overlay or a notification had been shown it stayed open in the background, and a paused game stayed paused.
- Medal clips and screenshots now show up in the overlay: the list stayed on "Loading…" when there were any.
- Security: Dexco's own windows can no longer be sent to another page or open new windows.

## 0.3.1 – 2026-12-23

- **Add a game that starts with a command**: Settings › Library › Add a game now also takes command-line arguments, for games opened through another program. The same .exe can be added more than once with different arguments.

## 0.3.0 – 2026-12-20

- **Add a game by hand**: Settings › Library › Add a game, choose its .exe and its name. It gets Steam artwork when the name matches, is tracked like the other games and can be removed from the same page.
- **Discord removed** for now: the Discord page, its button, the overlay item, its notifications and its settings are gone. It will come back reworked in a later version.

## 0.2.1 – 2026-12-12

- Setup: when Dexco is already installed, the installer asks whether to **repair** it (install again, keeping games, settings and themes) or to **uninstall** it.
- Interface size: it now stops growing where the interface no longer fits the screen, the settings categories scroll, and **Ctrl+0** sets it back to 100%.
- New start-up animation colors, matching the red Dexco icon.
- In-game menu: with many entries (Discord, integration panels) the game picture shrinks so every entry fits; "Close game" no longer runs into the clock.
- Themes can style one page only with `html[data-page="launcher" | "overlay" | "notify"]`, so a background meant for the launcher doesn't cover the game.
- New example theme: **Brace** (examples/themes/brace).

## 0.2.0 – 2026-12-12

### Community themes & integrations
- Install themes by copying a folder: they can change the colors, font and style of the launcher, overlay and notifications.
- Install integrations the same way. They run in a sandbox, can add games, show notifications, read some files and add a web panel, and only with the permissions you approve. New ones start off; an update that asks for more is switched off until you approve it.
- New **Community** page in Settings: open the folders, see each theme and integration with its state, enable them after seeing what they ask for.
- Optional local notification endpoint (127.0.0.1, off by default, protected by a token) so other programs on your PC can show notifications in game.
- Guide for authors: docs/community.md.

### Settings
- New **Controller** page: swap A and B (also in the overlay), stick sensitivity.
- New **Notifications** page: position (any corner), duration, plus the achievement and break reminder options.
- Appearance: cover size and clock (24-hour, 12-hour or hidden).
- General: start-up animation on or off, screensaver delay (or never).

## 0.1.0 – 2026-12-11

First public version of Dexco.

### Library
- One library for Steam, Epic Games, EA app, Ubisoft Connect and Xbox, found on the PC with no sign-in.
- Steam games you own but haven't installed, with one-click install.
- Covers, logos and artwork; the interface takes the colors of the selected game.
- Filters (All, Installed, Favorites, per store) and sorting (A–Z, Recently played, Most played, Most achievements, Completion).
- Play time, last played and achievement progress for every game.

### Console experience
- Full-screen, controller-first interface for Xbox, PlayStation and Switch controllers, plus keyboard and mouse.
- Start-up animation; with Moonlight/Sunshine it waits until the client has connected.
- Screensaver with your Medal clips after 10 minutes idle.
- Interface sounds, themes, interface size and reduced animations.

### In-game overlay (Xbox button or Alt+Shift+G)
- Resume, game volume, achievements, Medal clips and screenshots, Discord, library, close game.
- Going back to the library pauses and mutes the game (not for games with anti-cheat).
- Closing a game asks it to quit and save first; it's forced only if it doesn't respond.

### Notifications
- Achievement unlocked (Steam, Epic), break reminders, Discord messages, shown over the game.

### Discord
- Discord inside Dexco, from the home screen and the overlay, with an unread badge.
- Optional detailed notifications (who wrote, where, what) through Discord's local RPC.

### Other
- Languages: English, Italiano, Deutsch, Français.
- Automatic updates for the `.exe` installer; the `.msi` opens the download page.
