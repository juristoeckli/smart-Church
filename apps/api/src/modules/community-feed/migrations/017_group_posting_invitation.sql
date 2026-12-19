ALTER TABLE community_group_post_policies
  ADD COLUMN posting_invitation TEXT CHECK (
    posting_invitation IS NULL OR (
      char_length(posting_invitation) BETWEEN 1 AND 240
      AND posting_invitation=btrim(posting_invitation)
    )
  );
