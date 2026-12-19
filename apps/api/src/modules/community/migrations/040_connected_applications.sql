-- Only personal, linked applications carry contact_id before manager review.
CREATE UNIQUE INDEX group_join_requests_pending_contact_idx
  ON group_join_requests(department_id,group_id,contact_id)
  WHERE status='pending' AND contact_id IS NOT NULL;

-- The contact FK is SET NULL. If the linked person is removed, the application
-- must not turn into an anonymous request matchable to a different contact.
CREATE FUNCTION withdraw_unlinked_group_application() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status='pending' AND NEW.status='pending' AND OLD.contact_id IS NOT NULL AND NEW.contact_id IS NULL THEN
    NEW.status := 'withdrawn';
    NEW.withdrawn_at := now();
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER withdraw_unlinked_group_application
  BEFORE UPDATE OF contact_id ON group_join_requests FOR EACH ROW
  EXECUTE FUNCTION withdraw_unlinked_group_application();
