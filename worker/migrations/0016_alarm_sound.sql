-- An `alarm` kind Habit rings the phone's alarm sound or the song the app downloads from R2.
ALTER TABLE habits ADD COLUMN alarm_sound TEXT NOT NULL DEFAULT 'default' CHECK (alarm_sound IN ('default', 'song'));
