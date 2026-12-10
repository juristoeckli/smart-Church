ALTER TABLE church_calendar_website_settings
  ADD COLUMN website_tag_keys TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[] CHECK (
    cardinality(website_tag_keys)<=100 AND COALESCE(array_ndims(website_tag_keys),1)=1
    AND COALESCE(array_lower(website_tag_keys,1),1)=1 AND array_position(website_tag_keys,NULL::TEXT) IS NULL
  );
