/*
  Align DB with Prisma: @@unique([authorId, title]) on visual_novels.
  Run dedupe_visual_novel_author_title.sql first if migration fails on duplicates.
*/
IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = N'visual_novels_author_id_title_key'
    AND object_id = OBJECT_ID(N'dbo.visual_novels')
)
BEGIN
  CREATE UNIQUE NONCLUSTERED INDEX visual_novels_author_id_title_key
    ON dbo.visual_novels (author_id, title);
END
