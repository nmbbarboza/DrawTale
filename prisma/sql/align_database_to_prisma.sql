/*
  Alinha a base Azure SQL ao drawtale-backend/prisma/schema.prisma
  — só ADICIONA colunas em falta (idempotente). Executa uma vez no Query Editor.

  NÃO altera BIGINT ↔ INT em users (isso exige migração de dados e FKs).
*/

-- ========== dbo.users ==========
IF NOT EXISTS (
  SELECT 1 FROM sys.columns
  WHERE object_id = OBJECT_ID(N'dbo.users') AND name = N'verification_code'
)
BEGIN
  ALTER TABLE [dbo].[users] ADD [verification_code] VARCHAR(6) NULL;
END
GO

IF NOT EXISTS (
  SELECT 1 FROM sys.columns
  WHERE object_id = OBJECT_ID(N'dbo.users') AND name = N'verification_expires'
)
BEGIN
  ALTER TABLE [dbo].[users] ADD [verification_expires] DATETIME2 NULL;
END
GO

-- ========== dbo.scenes (sync / editor) ==========
IF NOT EXISTS (
  SELECT 1 FROM sys.columns
  WHERE object_id = OBJECT_ID(N'dbo.scenes') AND name = N'description'
)
BEGIN
  ALTER TABLE [dbo].[scenes] ADD [description] NVARCHAR(MAX) NULL;
END
GO

IF NOT EXISTS (
  SELECT 1 FROM sys.columns
  WHERE object_id = OBJECT_ID(N'dbo.scenes') AND name = N'scene_type'
)
BEGIN
  ALTER TABLE [dbo].[scenes] ADD [scene_type] VARCHAR(20) NULL;
END
GO

IF NOT EXISTS (
  SELECT 1 FROM sys.columns
  WHERE object_id = OBJECT_ID(N'dbo.scenes') AND name = N'orientation'
)
BEGIN
  ALTER TABLE [dbo].[scenes] ADD [orientation] VARCHAR(20) NULL;
END
GO

IF NOT EXISTS (
  SELECT 1 FROM sys.columns
  WHERE object_id = OBJECT_ID(N'dbo.scenes') AND name = N'width'
)
BEGIN
  ALTER TABLE [dbo].[scenes] ADD [width] INT NULL;
END
GO

IF NOT EXISTS (
  SELECT 1 FROM sys.columns
  WHERE object_id = OBJECT_ID(N'dbo.scenes') AND name = N'height'
)
BEGIN
  ALTER TABLE [dbo].[scenes] ADD [height] INT NULL;
END
GO

/*
  Opcional: se ai_result existir como NVARCHAR(4000) e quiseres igual ao DDL (MAX)
IF EXISTS (
  SELECT 1 FROM sys.columns c
  JOIN sys.types t ON c.user_type_id = t.user_type_id
  WHERE c.object_id = OBJECT_ID(N'dbo.moderation_queue')
    AND c.name = N'ai_result'
    AND t.name = N'nvarchar'
    AND c.max_length = 8000
)
BEGIN
  ALTER TABLE [dbo].[moderation_queue] ALTER COLUMN [ai_result] NVARCHAR(MAX) NULL;
END
GO
*/
