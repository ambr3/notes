# Seclusa Notes

A private notebook for your phone or computer.

- Write text notes, checklists, and drawings.
- Organise notes with labels, pins, reminders, archive, and bin.
- Save or share a backup (with optional password protection) and restore it later.
- Works offline once loaded and can be added to your home screen. No accounts, no adverts, and everything stays on your device.
- Open: https://ambr3.github.io/notes/

## Android APK (optional)

**The web app (PWA) is the recommended, most-checked version** — it updates itself and supports reminders.

An optional offline Android APK (built from `android/`) is available on [GitHub Releases](https://github.com/ambr3/notes/releases) or via the F-Droid repo (`https://ambr3.github.io/fdroid/repo`) if you want your notes kept separate from browser site-data clears:

- Built with AI help; the PWA is still the main version.
- No `INTERNET` permission — Android blocks all network access.
- Does **not** auto-update on its own (update via F-Droid or install new GitHub Releases manually), and reminders do not work in this version.
- Uninstalling the APK or clearing its Android app storage still deletes your notes, so keep backups.

### Automated scan results (MobSF)

Scanned the release APK (`0.2.19`, 23 Dec 2026) with [MobSF](https://github.com/MobSF/Mobile-Security-Framework-MobSF) v4.7.2, a free automated scanner. This is a machine check, not an independent security audit.

| Check | Result |
|---|---|
| Security score | 100 / 100 |
| High / Medium / Info / Secure | 0 / 0 / 0 / 1 |
| Trackers | 0 |
| Internet permission | None |

The earlier scan (score 94) flagged one library component (`ProfileInstallReceiver`). It has since been removed from the APK.

## Licence

GPL-3.0. See [LICENSE](LICENSE) and [LICENSE-GPL-3.0](LICENSE-GPL-3.0).

DM Sans and Sora fonts are included under the SIL Open Font License 1.1 (notices are in `assets/fonts/`).

## Disclaimer

These projects are built by a hobbyist with AI coding tools, mainly Cursor. I review the code as well as I can, but I'm not a professional software developer, and the code has not been independently security audited.

I've kept these apps static, with no server-side code, to limit the risk. Even so, use them at your own risk. I'd avoid relying on them for anything that handles sensitive data or needs strong security.

The code is open source, so anyone is welcome to read, improve, or fix it. If you spot a security issue or a bug, please open an issue or a pull request.
