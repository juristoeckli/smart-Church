CREATE TABLE community_website_manual_groups (
  department_id UUID NOT NULL REFERENCES community_website_groups_settings(department_id) ON DELETE CASCADE,
  id UUID NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120 AND title=btrim(title) AND title !~ '[[:cntrl:]]'),
  summary TEXT NOT NULL CHECK (
    length(summary)<=1000 AND summary=btrim(summary,E' \t\n') AND replace(replace(summary,chr(9),''),chr(10),'') !~ '[[:cntrl:]]'
  ),
  weekday INTEGER CHECK (weekday BETWEEN 1 AND 7),
  start_time TIME WITHOUT TIME ZONE CHECK (start_time<'24:00'::time AND extract(second FROM start_time)=0),
  meeting_name TEXT CHECK (
    length(meeting_name) BETWEEN 1 AND 120 AND meeting_name=btrim(meeting_name) AND meeting_name !~ '[[:cntrl:]]'
  ),
  meeting_address TEXT CHECK (
    length(meeting_address) BETWEEN 1 AND 500 AND meeting_address=btrim(meeting_address,E' \t\n')
    AND replace(replace(meeting_address,chr(9),''),chr(10),'') !~ '[[:cntrl:]]'
  ),
  category_id UUID,
  target_group_id UUID,
  age_group_ids UUID[] NOT NULL CHECK (
    cardinality(age_group_ids)<=100 AND COALESCE(array_ndims(age_group_ids),1)=1
    AND COALESCE(array_lower(age_group_ids,1),1)=1 AND array_position(age_group_ids,NULL::UUID) IS NULL
  ),
  signup_group_id UUID,
  published_at TIMESTAMPTZ,
  PRIMARY KEY (department_id,id)
);

CREATE INDEX community_website_manual_groups_published_idx ON community_website_manual_groups(department_id,lower(title),id)
  WHERE published_at IS NOT NULL;
