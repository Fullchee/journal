-- Phones and Phone settings (#43): each Android phone registers when the app opens; a Phone setting turns one Habit's
-- Alarm off on one Phone or moves it to another time there. No row means the Phone rings at the Habit's time.
CREATE TABLE phones (
  device TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  last_seen TEXT NOT NULL CHECK (last_seen GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);

CREATE TABLE phone_settings (
  habit_id TEXT NOT NULL REFERENCES habits (id) ON DELETE CASCADE,
  device TEXT NOT NULL REFERENCES phones (device) ON DELETE CASCADE,
  alarm_time TEXT CHECK (alarm_time GLOB '[0-2][0-9]:[0-5][0-9]'),
  PRIMARY KEY (habit_id, device)
);

-- A Silenced alarm silences every Phone, so it moves off the phone. Only one Day's list matters at a time.
CREATE TABLE silenced_alarms (
  day TEXT PRIMARY KEY CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  habits TEXT NOT NULL DEFAULT '[]'
);
