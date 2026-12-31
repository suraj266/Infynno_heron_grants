-- The history page filters on the kind of record and shows the newest entries first. The old index
-- had entity_id before id, so MySQL had to sort, or read past every entry of another kind. Nothing
-- looks up the entries of one record, so the new index replaces it.
ALTER TABLE audit_events
  DROP KEY ix_audit_entity,
  ADD KEY ix_audit_type (org_id, entity_type, id);
