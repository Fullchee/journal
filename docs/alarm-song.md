# Alarm song

An `alarm` kind Habit rings the phone's alarm sound or one song. The song lives in R2, not in git, because the repo is public.

## Upload or replace the song

Run this from the repo root. The file name in `content-disposition` is the title the Habit form shows.

```bash
bunx wrangler r2 object put "fullchee-dashboard-attachments/alarm-song/song" --remote \
  --file ~/Music/morning-song.opus \
  --content-type audio/ogg \
  --content-disposition 'attachment; filename="Morning Song.opus"'
```

For an MP3, use `--content-type audio/mpeg`.

## How the phone gets it

1. On each launch, the Android app asks the Worker for `/api/attachments/alarm-song/song` with the ETag of the song it holds.
2. If R2 holds new bytes, the app saves them to the phone's Alarms folder. Android 10 or later is required.
3. The Habit form then shows a Sound choice: the phone's default sound or the song.
4. Alarms play the saved copy, so they ring offline. A Habit set to the song rings the default sound until the song downloads.
