-- Pomodoro lock (M5): the Macs upload each finished Section and each timeline event. A device makes `client_id` when it
-- records the row, so a replayed offline upload stores nothing twice.
CREATE TABLE pomodoro_sections (
  id INTEGER PRIMARY KEY,
  client_id TEXT NOT NULL UNIQUE,
  device TEXT NOT NULL,
  focus_plan_id TEXT NOT NULL,
  task TEXT NOT NULL DEFAULT '',
  label TEXT NOT NULL,
  planned_minutes INTEGER NOT NULL CHECK (planned_minutes BETWEEN 10 AND 45),
  started_at TEXT NOT NULL,
  ended_at TEXT NOT NULL CHECK (ended_at >= started_at),
  outcome TEXT NOT NULL CHECK (outcome IN ('done', 'missed'))
);

CREATE INDEX pomodoro_sections_started_at ON pomodoro_sections (started_at);

-- Breaks, call holds, idle breaks and tamper events; `detail` is free text the dashboard shows as is.
CREATE TABLE pomodoro_events (
  id INTEGER PRIMARY KEY,
  client_id TEXT NOT NULL UNIQUE,
  device TEXT NOT NULL,
  at TEXT NOT NULL,
  type TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT ''
);

CREATE INDEX pomodoro_events_at ON pomodoro_events (at);

-- The shared timeline: the one Section the phone and the Macs follow, then its Break. `idle_at` is when its Break
-- ends, so a new claim can test "is anything running" in SQL.
CREATE TABLE pomodoro_now (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  client_id TEXT NOT NULL,
  device TEXT NOT NULL,
  label TEXT NOT NULL,
  planned_minutes INTEGER NOT NULL CHECK (planned_minutes BETWEEN 10 AND 45),
  break_minutes INTEGER NOT NULL CHECK (break_minutes BETWEEN 1 AND 60),
  started_at TEXT NOT NULL,
  ended_at TEXT CHECK (ended_at >= started_at),
  idle_at TEXT NOT NULL
);
