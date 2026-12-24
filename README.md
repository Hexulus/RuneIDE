<div align="center">
	<br />
	<img src="src/vs/workbench/browser/media/code-icon.svg" alt="RuneIDE logo" width="128" />
	<h1>RuneIDE</h1>
	<h3>VS Code without the AI, telemetry or Microsoft services</h3>
</div>

<div align="center">

[![license](https://img.shields.io/badge/license-MIT-8D76D5.svg)](LICENSE.txt)
[![based on Code - OSS 1.151.1](https://img.shields.io/badge/based%20on-Code%20--%20OSS%201.151.1-8D76D5.svg)](https://github.com/microsoft/vscode)
[![extensions from Open VSX](https://img.shields.io/badge/extensions-Open%20VSX-8D76D5.svg)](https://open-vsx.org)
[![Discord](https://img.shields.io/badge/Discord-join-8D76D5.svg?logo=discord&logoColor=white)](https://discord.gg/VsKURUXwJj)

</div>

RuneIDE is forked from [Code - OSS 1.151.1](https://github.com/microsoft/vscode). Rune IDE has its own changes and doesn't follow VS Code releases

- [Install](#install)
- [What's different](#whats-different)
- [Building](#building)
- [Coming from VS Code](#coming-from-vs-code)
- [Supported platforms](#supported-platforms)
- [License](#license)

## Install

Everything is on the [Releases](../../releases) page, for x64 and ARM64. Pick the one that matches your machine.

### Windows

- **User Installer** (`RuneIDEUserSetup-...exe`) installs just for you, no admin rights needed
- **System Installer** (`RuneIDESetup-...exe`) installs for everyone on the PC
- **.msi** same as the System Installer, but as an MSI (x64 only)
- **.zip** if you don't want to install anything

### macOS

Open the `.dmg` and drag RuneIDE into Applications. There's also a `.zip` if you prefer.

RuneIDE isn't signed, so macOS blocks it the first time. Go to **System Settings › Privacy & Security** and click **Open Anyway**. If macOS says the app is damaged, run:

```bash
xattr -dr com.apple.quarantine /Applications/RuneIDE.app
```

### Linux

- Debian, Ubuntu: `sudo apt install ./runeide_<version>_amd64.deb`
- Fedora, RHEL, openSUSE: `sudo dnf install ./runeide-<version>.x86_64.rpm`
- AppImage: `chmod +x RuneIDE-*.AppImage`, then run it
- Snap (x64 only): `sudo snap install --dangerous --classic ./runeide_<version>_amd64.snap`
- .tar.gz: extract it anywhere and run `bin/runeide`

On ARM64 swap `amd64` for `arm64` and `x86_64` for `aarch64`.

### Remote Host and Web Host

These are server builds for remote development

## What's different

- No Copilot, chat, inline chat, MCP or language model APIs
- Extensions come from [Open VSX](https://open-vsx.org)
- Telemetry is off
- RuneIDE Dark is the default theme, with Inter for the UI and Fira Code for the editor
- Reworked title bar, status bar, Welcome page, tool window icons and startup screen
- The integrated browser, Remote Tunnels and the Accounts button are gone
- A [Unity package](unity/com.nullrune.ide.runeide/README.md) so Unity picks RuneIDE as its script editor
- Multiple other changes

## Building

Required:

- Node 24.22.3
- pnpm, via `corepack enable`
- Python 3
- Windows: Visual Studio Build Tools and `signtool.exe` from the Windows SDK
- macOS: Xcode Command Line Tools
- Linux: gcc, make and `libx11-dev libxkbfile-dev libsecret-1-dev libkrb5-dev`

Run from source:

```bash
pnpm install
pnpm run compile
scripts\code.bat      # Windows
./scripts/code.sh     # macOS and Linux
```

Package it, with the platform as `win32`, `darwin` or `linux` and the arch as `x64` or `arm64`:

```bash
pnpm run gulp runeide-win32-x64-min
```

The release workflows in [.github/workflows](.github/workflows) have the full steps for every package type

Windows installer:

```bash
pnpm run gulp runeide-win32-x64-inno-updater
pnpm run gulp runeide-win32-x64-user-setup
```

## Coming from VS Code

RuneIDE has its own settings folder. To bring your VSCode settings over
| | VS Code | RuneIDE |
| --- | --- | --- |
| Windows | `%APPDATA%\Code\User` | `%APPDATA%\RuneIDE\User` |
| macOS | `~/Library/Application Support/Code/User` | `~/Library/Application Support/RuneIDE/User` |
| Linux | `~/.config/Code/User` | `~/.config/RuneIDE/User` |

## Supported platforms

- [x] Windows 10+ x64
- [ ] Windows 10+ ARM64
- [ ] macOS, Intel and Apple Silicon
- [ ] Linux x64 and ARM64, any distro with glibc 2.28 or newer

Only the platforms checked off have been tested so far

## Thanks

[Code - OSS](https://github.com/microsoft/vscode), [VSCodium](https://github.com/VSCodium/vscodium), [Open VSX](https://open-vsx.org), [Inter](https://rsms.me/inter/) and [Fira Code](https://github.com/tonsky/FiraCode).

## License

MIT, see [LICENSE.txt](LICENSE.txt). Based on Code - OSS, Copyright (c) Microsoft Corporation. Third-party notices are in [ThirdPartyNotices.txt](ThirdPartyNotices.txt). Inter and Fira Code are under the SIL Open Font License.

RuneIDE isn't affiliated with Microsoft
