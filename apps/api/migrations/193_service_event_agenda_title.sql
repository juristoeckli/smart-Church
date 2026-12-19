ALTER TABLE service_events ADD COLUMN agenda_title TEXT;
ALTER TABLE service_events ADD CONSTRAINT service_event_agenda_title_valid CHECK (
  agenda_title IS NULL OR (
    char_length(agenda_title) BETWEEN 1 AND 160
    AND agenda_title = btrim(agenda_title, U&' \00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')
    AND agenda_title !~ U&'[\0001-\001F\007F-\009F]'
  )
);
