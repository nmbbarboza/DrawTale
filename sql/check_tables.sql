SELECT name FROM sys.tables WHERE schema_id = SCHEMA_ID('dbo') AND name IN ('communities','community_members','_prisma_migrations') ORDER BY name;
