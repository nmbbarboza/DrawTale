/*
  Visualizações reais + notificações in-app (2026-02-15)
  Idempotente — seguro correr no Query Editor Azure.
*/

IF OBJECT_ID('dbo.novel_views', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.novel_views (
    id BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    novel_id BIGINT NOT NULL,
    user_id INT NULL,
    viewer_key VARCHAR(128) NOT NULL,
    created_at DATETIME2 NOT NULL CONSTRAINT DF_novel_views_created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_novel_views_novel FOREIGN KEY (novel_id) REFERENCES dbo.visual_novels(id) ON DELETE CASCADE,
    CONSTRAINT FK_novel_views_user FOREIGN KEY (user_id) REFERENCES dbo.users(id)
  );
  CREATE INDEX IX_novel_views_novel_created ON dbo.novel_views (novel_id, created_at DESC);
  CREATE INDEX IX_novel_views_novel_viewer ON dbo.novel_views (novel_id, viewer_key);
END
GO

IF OBJECT_ID('dbo.notifications', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.notifications (
    id BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    user_id INT NOT NULL,
    type VARCHAR(30) NOT NULL,
    title VARCHAR(200) NULL,
    message VARCHAR(500) NOT NULL,
    novel_id BIGINT NULL,
    actor_id INT NULL,
    community_id BIGINT NULL,
    reference_id VARCHAR(80) NULL,
    read_at DATETIME2 NULL,
    created_at DATETIME2 NOT NULL CONSTRAINT DF_notifications_created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_notifications_user FOREIGN KEY (user_id) REFERENCES dbo.users(id) ON DELETE CASCADE,
    CONSTRAINT FK_notifications_actor FOREIGN KEY (actor_id) REFERENCES dbo.users(id),
    CONSTRAINT FK_notifications_novel FOREIGN KEY (novel_id) REFERENCES dbo.visual_novels(id),
    CONSTRAINT FK_notifications_community FOREIGN KEY (community_id) REFERENCES dbo.communities(id)
  );
  CREATE INDEX IX_notifications_user_read_created ON dbo.notifications (user_id, read_at, created_at DESC);
  CREATE UNIQUE NONCLUSTERED INDEX UQ_notifications_user_reference
    ON dbo.notifications (user_id, reference_id) WHERE reference_id IS NOT NULL;
END
GO
 