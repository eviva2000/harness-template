-- Runs once, when the data volume is first created.
-- The test database is separate so tests never write to app_dev (AC-3.2).
CREATE DATABASE app_test OWNER app;
