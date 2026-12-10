CREATE TABLE community_website_group_previews (
  department_id UUID NOT NULL REFERENCES community_website_groups_settings(department_id) ON DELETE CASCADE,
  group_id UUID NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  preview_title TEXT CHECK (
    length(preview_title) BETWEEN 1 AND 120 AND preview_title=btrim(preview_title) AND preview_title !~ '[[:cntrl:]]'
  ),
  preview_summary TEXT CHECK (
    length(preview_summary) BETWEEN 1 AND 1000 AND preview_summary=btrim(preview_summary,E' \t\n')
    AND replace(replace(preview_summary,chr(9),''),chr(10),'') !~ '[[:cntrl:]]'
  ),
  hidden BOOLEAN NOT NULL,
  PRIMARY KEY (department_id,group_id)
);
