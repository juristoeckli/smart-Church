CREATE TABLE website_analytics_settings (
  department_id uuid PRIMARY KEY REFERENCES departments(id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision > 0),
  enabled boolean NOT NULL,
  timezone text NOT NULL CHECK (length(timezone) BETWEEN 1 AND 80),
  default_days integer NOT NULL CHECK (default_days IN (7,30,90,365))
);

CREATE TABLE website_analytics_buckets (
  department_id uuid NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  bucket timestamptz NOT NULL CHECK (date_trunc('minute',bucket AT TIME ZONE 'UTC')=(bucket AT TIME ZONE 'UTC') AND (extract(minute FROM bucket AT TIME ZONE 'UTC')::integer % 15)=0),
  page_key text NOT NULL CHECK (length(page_key) BETWEEN 1 AND 100),
  page_title text NOT NULL CHECK (length(page_title)<=200),
  browser text NOT NULL CHECK (browser IN ('Chrome','Edge','Firefox','Safari','Opera','Other','Unknown')),
  os text NOT NULL CHECK (os IN ('Windows','macOS','iOS','Android','Linux','ChromeOS','Other','Unknown')),
  device text NOT NULL CHECK (device IN ('desktop','mobile','tablet','unknown')),
  country text NOT NULL CHECK (country='unknown' OR country ~ '^[A-Z]{2}$'),
  referrer text NOT NULL CHECK (length(referrer) BETWEEN 1 AND 253),
  pageviews bigint NOT NULL CHECK (pageviews>=0),
  visits bigint NOT NULL CHECK (visits>=0),
  visitors bigint NOT NULL CHECK (visitors>=0),
  bounces bigint NOT NULL CHECK (bounces>=0 AND bounces<=visits),
  duration_seconds bigint NOT NULL CHECK (duration_seconds>=0),
  PRIMARY KEY (department_id,bucket,page_key,browser,os,device,country,referrer)
);
CREATE INDEX website_analytics_page_range
  ON website_analytics_buckets(department_id,page_key,bucket);
