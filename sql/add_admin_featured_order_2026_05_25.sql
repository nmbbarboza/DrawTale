/*
  Backend cards alignment (2026-05-25)
  Idempotente — Azure SQL Query Editor / SSMS.
  - isFavourited: novel_favorites (por utilizador + obra)
  - admin featured: visual_novels.featured_order
*/

-- Favoritos persistentes (isFavourited em GET /api/novels/:id)
IF OBJECT_ID('dbo.novel_favorites', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.novel_favorites (
    id BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    novel_id BIGINT NOT NULL,
    user_id INT NOT NULL,
    created_at DATETIME2 NOT NULL CONSTRAINT DF_novel_favorites_created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_novel_favorites_novel FOREIGN KEY (novel_id) REFERENCES dbo.visual_novels(id),
    CONSTRAINT FK_novel_favorites_user FOREIGN KEY (user_id) REFERENCES dbo.users(id),
    CONSTRAINT UQ_novel_favorites_novel_user UNIQUE (novel_id, user_id)
  );
END
GO

IF NOT EXISTS (
  SELECT 1
  FROM sys.indexes
  WHERE name = 'IX_novel_favorites_user_novel'
    AND object_id = OBJECT_ID('dbo.novel_favorites')
)
BEGIN
  CREATE INDEX IX_novel_favorites_user_novel
    ON dbo.novel_favorites (user_id, novel_id);
END
GO

IF COL_LENGTH('dbo.visual_novels', 'featured_order') IS NULL
BEGIN
  ALTER TABLE dbo.visual_novels ADD featured_order INT NULL;
END
GO

IF NOT EXISTS (
  SELECT 1
  FROM sys.indexes
  WHERE name = 'IX_visual_novels_featured_order'
    AND object_id = OBJECT_ID('dbo.visual_novels')
)
BEGIN
  CREATE INDEX IX_visual_novels_featured_order
    ON dbo.visual_novels (featured, featured_order, updated_at DESC);
END
GO
