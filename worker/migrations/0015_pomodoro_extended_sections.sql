-- Extensions and call holds run a Section past 45 minutes, so only a day (1440 minutes, MAX_SECTION_MINUTES) bounds
-- it. SQLite can't change a CHECK, so both tables that hold planned_minutes are rebuilt as in 0014; nothing references
-- them.
CREATE TABLE pomodoro_sections_new (
  id INTEGER PRIMARY KEY,
  client_id TEXT NOT NULL UNIQUE,
  device TEXT NOT NULL,
  focus_plan_id TEXT NOT NULL,
  task TEXT NOT NULL DEFAULT '',
  label TEXT NOT NULL,
  planned_minutes INTEGER NOT NULL CHECK (planned_minutes BETWEEN 10 AND 1440),
  started_at TEXT NOT NULL,
  ended_at TEXT NOT NULL CHECK (ended_at >= started_at),
  outcome TEXT NOT NULL CHECK (outcome IN ('done', 'missed'))
);

INSERT INTO pomodoro_sections_new SELECT * FROM pomodoro_sections;

DROP TABLE pomodoro_sections;

ALTER TABLE pomodoro_sections_new RENAME TO pomodoro_sections;

CREATE INDEX pomodoro_sections_started_at ON pomodoro_sections (started_at);

CREATE TABLE pomodoro_now_new (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  client_id TEXT NOT NULL,
  device TEXT NOT NULL,
  label TEXT NOT NULL,
  planned_minutes INTEGER NOT NULL CHECK (planned_minutes BETWEEN 10 AND 1440),
  break_minutes INTEGER NOT NULL CHECK (break_minutes BETWEEN 1 AND 60),
  started_at TEXT NOT NULL,
  ended_at TEXT CHECK (ended_at >= started_at),
  break_ends_at TEXT NOT NULL
);

INSERT INTO pomodoro_now_new SELECT * FROM pomodoro_now;

DROP TABLE pomodoro_now;

ALTER TABLE pomodoro_now_new RENAME TO pomodoro_now;
