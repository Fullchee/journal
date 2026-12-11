-- Edited Day timeline: a device deletes a Section by its `client_id`. The id stays here, so a replayed upload of
-- that Section, or a later edit from a device that hadn't heard, never brings it back.
CREATE TABLE pomodoro_deleted_sections (client_id TEXT PRIMARY KEY);
