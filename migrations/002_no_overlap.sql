-- Database-level guard: one person can never hold two overlapping shifts.
CREATE TRIGGER shifts_no_overlap_insert BEFORE INSERT ON shifts
WHEN EXISTS (SELECT 1 FROM shifts s WHERE s.user_id = NEW.user_id
             AND s.starts_at < NEW.ends_at AND s.ends_at > NEW.starts_at)
BEGIN SELECT RAISE(ABORT, 'SHIFT_OVERLAP'); END;

CREATE TRIGGER shifts_no_overlap_update BEFORE UPDATE ON shifts
WHEN EXISTS (SELECT 1 FROM shifts s WHERE s.user_id = NEW.user_id AND s.id <> OLD.id
             AND s.starts_at < NEW.ends_at AND s.ends_at > NEW.starts_at)
BEGIN SELECT RAISE(ABORT, 'SHIFT_OVERLAP'); END;
