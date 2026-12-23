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

Grab `RuneIDESetup.exe` from [Releases](../../releases). It installs per user, so no admin rights needed.

It's Windows x64 only for now. On macOS or Linux you'll have to [build it yourself](#building).

## What's different

- No Copilot, chat, inline chat, MCP or language model APIs
- Extensions come from [Open VSX](https://open-vsx.org)
- Telemetry is off
- RuneIDE Dark is the default theme, with Inter for the UI and Fira Code for the editor
- Reworked title bar, status bar, Welcome page, tool window icons and startup screen
- The integrated browser, Remote Tunnels and the Accounts button are gone
- A [Unity package](unity/com.nullrune.ide.runeide/README.md) so Unity picks RuneIDE as its script editor

## Building

Required:

- Node 24.22.3
- pnpm, via `corepack enable`
- Python 3
- Visual Studio Build Tools
- Windows Only: `signtool.exe` from Windows SDK

Run from source:

```bash
pnpm install
pnpm run compile
scripts\code.bat
```

Package it:

```bash
pnpm run gulp runeide-win32-x64-min
```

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
- [ ] macOS
- [ ] Linux

The other platforms should build, but hasn't been tested yet

## Thanks

[Code - OSS](https://github.com/microsoft/vscode), [VSCodium](https://github.com/VSCodium/vscodium), [Open VSX](https://open-vsx.org), [Inter](https://rsms.me/inter/) and [Fira Code](https://github.com/tonsky/FiraCode).

## License

MIT, see [LICENSE.txt](LICENSE.txt). Based on Code - OSS, Copyright (c) Microsoft Corporation. Third-party notices are in [ThirdPartyNotices.txt](ThirdPartyNotices.txt). Inter and Fira Code are under the SIL Open Font License.

RuneIDE isn't affiliated with Microsoft
