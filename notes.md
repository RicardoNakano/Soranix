## What's new

**Play links in Soranix**
- Spotify, YouTube Music and SoundCloud links play in Soranix: songs, albums, playlists, artists, Spotify episodes and podcasts, and short links (youtu.be, spotify.link, on.soundcloud.com).
- Copy a link in Discord, Telegram or your browser and a "Play in Soranix?" notification pops up. Click it to play.
- Or press Ctrl+V on Soranix, paste into the search box and press Enter, or drag a link onto Soranix.
- A link from another service switches Soranix over and plays it there.
- Settings > Links: turn the copied-link notification off, or have `spotify:` links open in Soranix instead of the Spotify app (off by default; turning it off gives them back to Spotify).

**Minimize to tray and start with Windows**
- Settings > Minimize to tray: Soranix gets an icon next to the clock and minimizing hides it from the taskbar. Click the icon to show or hide it; right-click it for Play / Pause, Next, Previous and Quit.
- Settings > Open Soranix when Windows starts. With the tray on, it starts quietly in the tray.

**Equalizer**
- A classic 10-band equalizer window (EQ button on the player, or Alt+G) for Spotify, YouTube Music and SoundCloud.

**Spotify: far fewer Web API requests**
- Playlists, albums, artists and search are read through a hidden Spotify web session (like spotifast), so Soranix hits Spotify's rate limits much less. Settings > Spotify web session.

**SoundCloud**
- Sign-in rebuilt: one SoundCloud browser, a real Chrome identity, and Google, Facebook and Apple sign-in windows work.
- Likes, unlikes and playlist changes go through SoundCloud's own page, and liking is instant.
- Playlists you make or like show up in the library.
- Full control of your own playlists: rename, description, public / private, delete, remove songs and move them.

**Everything else**
- Copy link works for every song, playlist, album and artist on every service (several songs at once too).
- Pop-ups are normal windows: you can keep using Soranix while one is open.
- The volume bar's colour follows the level (YouTube Music red to pink, SoundCloud orange to yellow).
- Turning the video off in YouTube Music brings the cover back.

**Uses much less memory**
- About 1.2 GB down to about 0.5 GB in Spotify mode: the hidden Spotify web session no longer loads pictures, fonts, video or DRM, and closes itself after 5 idle minutes (it reopens by itself when needed).
- The copied-link watcher is a 5 KB helper instead of PowerShell.
