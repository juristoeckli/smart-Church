CREATE TABLE churchtools_migration_group_visibility (
  department_id UUID NOT NULL,
  group_id UUID NOT NULL,
  instance_url TEXT NOT NULL CHECK (length(instance_url) BETWEEN 10 AND 255),
  source_group_id TEXT NOT NULL CHECK (
    source_group_id ~ '^[1-9][0-9]{0,15}$' AND
    (length(source_group_id) < 16 OR source_group_id COLLATE "C" <= '9007199254740991')
  ),
  source_group_guid UUID NOT NULL,
  source_visibility TEXT CHECK (source_visibility IN ('public','internal','restricted','hidden')),
  source_lifecycle TEXT CHECK (source_lifecycle IN ('active','draft','ended','archived')),
  public_name TEXT CHECK (length(public_name) BETWEEN 1 AND 120 AND btrim(public_name)<>''),
  public_description TEXT CHECK (length(public_description) <= 1000),
  PRIMARY KEY (department_id,group_id),
  UNIQUE (department_id,instance_url,source_group_id),
  UNIQUE (department_id,instance_url,source_group_guid),
  FOREIGN KEY (department_id,group_id) REFERENCES church_groups(department_id,id) ON DELETE CASCADE,
  CHECK (
    (public_name IS NULL AND public_description IS NULL) OR
    (public_name IS NOT NULL AND public_description IS NOT NULL
      AND source_visibility IS NOT DISTINCT FROM 'public'
      AND source_lifecycle IS NOT DISTINCT FROM 'active')
  )
);
