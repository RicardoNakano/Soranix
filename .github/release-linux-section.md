| Distribution | Download |
|---|---|
| Ubuntu / Debian / Mint | `soranix_<version>_amd64.deb` |
| Other Linux (x64) | `Soranix-<version>-x86_64.AppImage` |

- **.deb:** install it with
  ```
  sudo apt install ./soranix_<version>_amd64.deb
  ```
- **AppImage:** make it executable and run it. On Ubuntu 24.04 or newer it may need `--no-sandbox`:
  ```
  chmod +x Soranix-<version>-x86_64.AppImage
  ./Soranix-<version>-x86_64.AppImage --no-sandbox
  ```

It has every feature of the Windows version. A few things work a little differently:

- **Updates:** Soranix tells you about a new version and installs it when you agree. The `.deb` asks for your password.
- **Lower music while someone talks** needs `pulseaudio-utils`.
- **Player buttons:** right-click the Soranix icon in the taskbar, instead of the buttons under the Windows taskbar preview.
- **Global hotkeys:** with Wayland, the desktop may keep them from working in other apps.
