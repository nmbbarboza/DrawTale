-- Azure SQL / SQL Server: add Scene dimensions (must match prisma/schema.prisma Scene.width / Scene.height)
-- Run once against vncomunity_db (or your DB) if sync fails with: column height does not exist

IF COL_LENGTH('dbo.scenes', 'width') IS NULL
BEGIN
  ALTER TABLE [dbo].[scenes] ADD [width] INT NULL;
END
GO

IF COL_LENGTH('dbo.scenes', 'height') IS NULL
BEGIN
  ALTER TABLE [dbo].[scenes] ADD [height] INT NULL;
END
GO
