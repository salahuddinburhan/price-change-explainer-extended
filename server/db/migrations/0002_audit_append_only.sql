-- 0002: the audit log can only grow. Any UPDATE or DELETE is aborted by the database itself,
-- so neither the app nor a bug in it can change the record (PR-4).
CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log
BEGIN
  SELECT RAISE(ABORT, 'audit_log is append-only');
END;
CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log
BEGIN
  SELECT RAISE(ABORT, 'audit_log is append-only');
END;
-- decisions are final too
CREATE TRIGGER decisions_no_update BEFORE UPDATE ON decisions
BEGIN
  SELECT RAISE(ABORT, 'decisions are final');
END;
CREATE TRIGGER decisions_no_delete BEFORE DELETE ON decisions
BEGIN
  SELECT RAISE(ABORT, 'decisions are final');
END;
-- history is kept: a submission is never deleted, and its supplier data never changes
CREATE TRIGGER submissions_no_delete BEFORE DELETE ON submissions
BEGIN
  SELECT RAISE(ABORT, 'submissions are kept');
END;
CREATE TRIGGER submissions_fixed_fields BEFORE UPDATE OF vendor_id, material_id, price, currency, per, effective_date, reason, created_at ON submissions
BEGIN
  SELECT RAISE(ABORT, 'a submission cannot be changed; submit a new one');
END;
CREATE TRIGGER submissions_status_flow BEFORE UPDATE OF status ON submissions
WHEN OLD.status <> 'pending' OR NEW.status NOT IN ('approved', 'rejected')
BEGIN
  SELECT RAISE(ABORT, 'a submission goes from pending to approved or rejected only once');
END;
