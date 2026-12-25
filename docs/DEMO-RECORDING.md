# Recording the README demo

A short, silent loop for the top of the README: 10–15 seconds, under 10 MB, no personal data.

## Before recording

- Start Charles from source with sample data and a separate profile, so your own chats, accounts and
  `%APPDATA%\Charles` are never shown and your running Charles is left alone:

  ```cmd
  npm run build
  set APPDATA=%TEMP%\charles-demo-profile
  npx electron . --demo
  ```
- Use a clean desktop: plain wallpaper, no other windows, no desktop icons, taskbar notifications off
  (**Windows Settings → System → Notifications → Do not disturb**).
- Display: 1920 × 1080 at 100 % scaling. Record the full screen; the result is scaled down later.
- Interface language: English.

## Shots

| Time | Shot | What happens |
| --- | --- | --- |
| 0.0–2.5 s | Island closed | The cursor moves to the top of the screen; the dynamic island opens. Slime is visible. |
| 2.5–5.5 s | Question | A short question is typed into the island, for example “Summarise this week’s notes”. |
| 5.5–8.5 s | Answer | The answer streams in the island. |
| 8.5–11.5 s | Panel | The chat expands into the panel; operation steps and a subagent row are visible. |
| 11.5–14.0 s | Back | The panel closes and the island returns to its closed state, so the loop restarts cleanly. |

Keep each shot steady. Move the cursor slowly and in straight lines.

## Privacy check (before publishing)

Step through the recording frame by frame and confirm that none of these are visible:

- account names, e-mail addresses, avatars or provider usage of a real account;
- real chat titles, file names, folder paths (for example `C:\Users\…`) or project names;
- notifications, mail previews, WhatsApp cards, calendar entries or contacts;
- the clock and date in the taskbar if they matter to you, and any browser tab or window title.

If anything appears, record again; do not blur it afterwards.

## Converting with ffmpeg

Trim to 14 seconds, scale to 960 px wide, 15 frames per second, and build an optimised palette:

```cmd
ffmpeg -ss 0 -t 14 -i demo-raw.mp4 -vf "fps=15,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle" -loop 0 docs\images\demo.gif
```

If the GIF is 10 MB or larger, lower `fps` to 12, the width to 800 or `max_colors` to 96.

An MP4 for the release page or a GitHub upload (usually well under 10 MB):

```cmd
ffmpeg -ss 0 -t 14 -i demo-raw.mp4 -vf "fps=30,scale=1280:-2:flags=lanczos" -c:v libx264 -preset slow -crf 26 -pix_fmt yuv420p -movflags +faststart -an demo.mp4
```

`-an` removes the audio track. Check the size with `dir docs\images\demo.gif` before committing.

## Adding it to the README

Put the file at `docs/images/demo.gif` and replace the demo placeholder comment near the top of `README.md` with
the image line it contains. Keep the `alt` text descriptive.
