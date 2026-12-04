-- Runs once when the Postgres volume is first created.
-- A separate database keeps automated tests away from your real data.
CREATE DATABASE taskboard_test;
