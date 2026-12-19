ALTER TABLE service_staffing_roles
  ADD COLUMN description TEXT NOT NULL DEFAULT '' CHECK (char_length(description)<=500),
  ADD COLUMN sort_order INTEGER CHECK (sort_order BETWEEN 0 AND 10000),
  ADD COLUMN calendar_title_addition TEXT NOT NULL DEFAULT '' CHECK (char_length(calendar_title_addition)<=120);
