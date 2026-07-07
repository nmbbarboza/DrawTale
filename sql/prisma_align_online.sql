/*
  Prisma alignment patch (idempotent)
  Target: drawtale-backend/prisma/schema.prisma
  Safe for existing Azure SQL databases (only adds missing objects/columns/indexes)
*/

-- users: verification + mobile activation
IF COL_LENGTH('dbo.users', 'verification_code') IS NULL
BEGIN
  ALTER TABLE [dbo].[users] ADD [verification_code] VARCHAR(6) NULL;
END
GO

IF COL_LENGTH('dbo.users', 'verification_expires') IS NULL
BEGIN
  ALTER TABLE [dbo].[users] ADD [verification_expires] DATETIME2 NULL;
END
GO

IF COL_LENGTH('dbo.users', 'mobile_activated_at') IS NULL
BEGIN
  ALTER TABLE [dbo].[users] ADD [mobile_activated_at] DATETIME2 NULL;
END
GO

-- scenes extra fields used by sync/runtime
IF COL_LENGTH('dbo.scenes', 'description') IS NULL
BEGIN
  ALTER TABLE [dbo].[scenes] ADD [description] NVARCHAR(MAX) NULL;
END
GO

IF COL_LENGTH('dbo.scenes', 'scene_type') IS NULL
BEGIN
  ALTER TABLE [dbo].[scenes] ADD [scene_type] VARCHAR(20) NULL;
END
GO

IF COL_LENGTH('dbo.scenes', 'orientation') IS NULL
BEGIN
  ALTER TABLE [dbo].[scenes] ADD [orientation] VARCHAR(20) NULL;
END
GO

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

-- trusted devices
IF OBJECT_ID('dbo.trusted_devices', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.trusted_devices (
    id INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    user_id INT NOT NULL,
    device_id VARCHAR(128) NOT NULL,
    created_at DATETIME2 NOT NULL CONSTRAINT DF_trusted_devices_created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_trusted_devices_user FOREIGN KEY (user_id) REFERENCES dbo.users(id) ON DELETE CASCADE,
    CONSTRAINT UQ_trusted_devices_user_device UNIQUE (user_id, device_id)
  );
END
GO

-- desktop login challenges
IF OBJECT_ID('dbo.desktop_login_challenges', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.desktop_login_challenges (
    id BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    public_id VARCHAR(36) NOT NULL,
    user_id INT NOT NULL,
    device_id VARCHAR(128) NOT NULL,
    code_hash VARCHAR(64) NOT NULL,
    expires_at DATETIME2 NOT NULL,
    used_at DATETIME2 NULL,
    access_token NVARCHAR(4000) NULL,
    refresh_token NVARCHAR(2000) NULL,
    created_at DATETIME2 NOT NULL CONSTRAINT DF_dlc_created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_dlc_user FOREIGN KEY (user_id) REFERENCES dbo.users(id) ON DELETE CASCADE,
    CONSTRAINT UQ_dlc_public_id UNIQUE (public_id)
  );
END
GO

IF NOT EXISTS (
  SELECT 1
  FROM sys.indexes
  WHERE name = 'IX_dlc_user_pending'
    AND object_id = OBJECT_ID('dbo.desktop_login_challenges')
)
BEGIN
  CREATE INDEX IX_dlc_user_pending ON dbo.desktop_login_challenges (user_id) WHERE used_at IS NULL;
END
GO

-- community posts
IF OBJECT_ID('dbo.community_posts', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.community_posts (
    id BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    author_id INT NOT NULL,
    novel_id BIGINT NULL,
    title VARCHAR(200) NOT NULL,
    excerpt NVARCHAR(MAX) NULL,
    cover_image_url VARCHAR(255) NULL,
    post_type VARCHAR(30) NOT NULL CONSTRAINT DF_community_posts_post_type DEFAULT 'GRAPHIC_NOVEL',
    status VARCHAR(30) NOT NULL CONSTRAINT DF_community_posts_status DEFAULT 'published',
    created_at DATETIME2 NOT NULL CONSTRAINT DF_community_posts_created_at DEFAULT SYSUTCDATETIME(),
    updated_at DATETIME2 NOT NULL CONSTRAINT DF_community_posts_updated_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_community_posts_author FOREIGN KEY (author_id) REFERENCES dbo.users(id),
    CONSTRAINT FK_community_posts_novel FOREIGN KEY (novel_id) REFERENCES dbo.visual_novels(id) ON DELETE SET NULL
  );
END
GO

IF NOT EXISTS (
  SELECT 1
  FROM sys.indexes
  WHERE name = 'IX_community_posts_status_created_at_id'
    AND object_id = OBJECT_ID('dbo.community_posts')
)
BEGIN
  CREATE INDEX IX_community_posts_status_created_at_id
    ON dbo.community_posts (status, created_at DESC, id DESC);
END
GO

IF NOT EXISTS (
  SELECT 1
  FROM sys.indexes
  WHERE name = 'IX_community_posts_author_id_created_at'
    AND object_id = OBJECT_ID('dbo.community_posts')
)
BEGIN
  CREATE INDEX IX_community_posts_author_id_created_at
    ON dbo.community_posts (author_id, created_at DESC);
END
GO

IF COL_LENGTH('dbo.visual_novels', 'genre') IS NULL
BEGIN
  ALTER TABLE dbo.visual_novels ADD genre VARCHAR(50) NULL;
END
GO

IF COL_LENGTH('dbo.visual_novels', 'featured') IS NULL
BEGIN
  ALTER TABLE dbo.visual_novels ADD featured BIT NOT NULL CONSTRAINT DF_visual_novels_featured DEFAULT 0;
END
GO

-- Metadados de publicação / Studio (alinhado com Prisma VisualNovel)
IF COL_LENGTH('dbo.visual_novels', 'local_project_id') IS NULL
BEGIN
  ALTER TABLE dbo.visual_novels ADD local_project_id VARCHAR(64) NULL;
END
GO

IF COL_LENGTH('dbo.visual_novels', 'tags_json') IS NULL
BEGIN
  ALTER TABLE dbo.visual_novels ADD tags_json NVARCHAR(MAX) NULL;
END
GO

IF COL_LENGTH('dbo.visual_novels', 'age_rating') IS NULL
BEGIN
  ALTER TABLE dbo.visual_novels ADD age_rating VARCHAR(30) NULL;
END
GO

IF COL_LENGTH('dbo.visual_novels', 'language') IS NULL
BEGIN
  ALTER TABLE dbo.visual_novels ADD language VARCHAR(20) NULL;
END
GO

IF COL_LENGTH('dbo.visual_novels', 'visibility') IS NULL
BEGIN
  ALTER TABLE dbo.visual_novels ADD visibility VARCHAR(20) NULL;
END
GO

/* Um projeto local por autor (opcional): ignorar NULLs duplicados no índice filtrado */
IF COL_LENGTH('dbo.visual_novels', 'local_project_id') IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE name = 'UQ_visual_novels_author_local_project'
      AND object_id = OBJECT_ID('dbo.visual_novels')
  )
BEGIN
  CREATE UNIQUE NONCLUSTERED INDEX UQ_visual_novels_author_local_project
    ON dbo.visual_novels (author_id, local_project_id)
    WHERE local_project_id IS NOT NULL;
END
GO

IF OBJECT_ID('dbo.novel_ratings', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.novel_ratings (
    id BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    novel_id BIGINT NOT NULL,
    user_id INT NOT NULL,
    score INT NOT NULL,
    created_at DATETIME2 NOT NULL CONSTRAINT DF_novel_ratings_created DEFAULT SYSUTCDATETIME(),
    updated_at DATETIME2 NOT NULL CONSTRAINT DF_novel_ratings_updated DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_novel_ratings_novel FOREIGN KEY (novel_id) REFERENCES dbo.visual_novels(id),
    CONSTRAINT FK_novel_ratings_user FOREIGN KEY (user_id) REFERENCES dbo.users(id),
    CONSTRAINT UQ_novel_ratings_novel_user UNIQUE (novel_id, user_id),
    CONSTRAINT CK_novel_ratings_score CHECK (score BETWEEN 1 AND 5)
  );
END
GO

IF OBJECT_ID('dbo.user_follows', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.user_follows (
    id BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    follower_id INT NOT NULL,
    following_id INT NOT NULL,
    created_at DATETIME2 NOT NULL CONSTRAINT DF_user_follows_created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_user_follows_follower FOREIGN KEY (follower_id) REFERENCES dbo.users(id),
    CONSTRAINT FK_user_follows_following FOREIGN KEY (following_id) REFERENCES dbo.users(id),
    CONSTRAINT UQ_user_follows_pair UNIQUE (follower_id, following_id)
  );
END
GO

IF OBJECT_ID('dbo.novel_comments', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.novel_comments (
    id BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    novel_id BIGINT NOT NULL,
    user_id INT NOT NULL,
    parent_id BIGINT NULL,
    text NVARCHAR(MAX) NOT NULL,
    created_at DATETIME2 NOT NULL CONSTRAINT DF_novel_comments_created DEFAULT SYSUTCDATETIME(),
    updated_at DATETIME2 NOT NULL CONSTRAINT DF_novel_comments_updated DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_novel_comments_novel FOREIGN KEY (novel_id) REFERENCES dbo.visual_novels(id),
    CONSTRAINT FK_novel_comments_user FOREIGN KEY (user_id) REFERENCES dbo.users(id),
    CONSTRAINT FK_novel_comments_parent FOREIGN KEY (parent_id) REFERENCES dbo.novel_comments(id)
  );
END
GO

IF OBJECT_ID('dbo.comment_likes', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.comment_likes (
    id BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    comment_id BIGINT NOT NULL,
    user_id INT NOT NULL,
    created_at DATETIME2 NOT NULL CONSTRAINT DF_comment_likes_created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_comment_likes_comment FOREIGN KEY (comment_id) REFERENCES dbo.novel_comments(id) ON DELETE CASCADE,
    CONSTRAINT FK_comment_likes_user FOREIGN KEY (user_id) REFERENCES dbo.users(id),
    CONSTRAINT UQ_comment_likes_comment_user UNIQUE (comment_id, user_id)
  );
END
GO

/*
  Backend cards alignment (2026-05-25)
  - isFavourited (obras): dbo.novel_favorites — não é coluna na VN; API consulta (novel_id, user_id)
  - likedByMe (comentários): dbo.comment_likes (bloco acima)
  - admin featured: visual_novels.featured_order
*/

-- Favoritos persistentes por utilizador (POST/GET favourite → isFavourited)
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

-- Ordem das VNs em destaque (admin PATCH /admin/featured)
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

-- reading structure: continuous (global rating) vs anthology (per-scene ratings)
IF COL_LENGTH('dbo.visual_novels', 'reading_structure') IS NULL
BEGIN
  ALTER TABLE dbo.visual_novels
    ADD reading_structure VARCHAR(20) NOT NULL
      CONSTRAINT DF_visual_novels_reading_structure DEFAULT 'continuous';
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'scene_ratings' AND schema_id = SCHEMA_ID('dbo'))
BEGIN
  CREATE TABLE dbo.scene_ratings (
    id BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    scene_id BIGINT NOT NULL,
    user_id INT NOT NULL,
    score INT NOT NULL,
    created_at DATETIME2 NOT NULL CONSTRAINT DF_scene_ratings_created DEFAULT SYSUTCDATETIME(),
    updated_at DATETIME2 NOT NULL CONSTRAINT DF_scene_ratings_updated DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_scene_ratings_scene FOREIGN KEY (scene_id) REFERENCES dbo.scenes(id) ON DELETE CASCADE,
    CONSTRAINT FK_scene_ratings_user FOREIGN KEY (user_id) REFERENCES dbo.users(id),
    CONSTRAINT UQ_scene_ratings_scene_user UNIQUE (scene_id, user_id)
  );
END
GO

IF NOT EXISTS (
  SELECT 1
  FROM sys.indexes
  WHERE name = 'IX_scene_ratings_scene_user'
    AND object_id = OBJECT_ID('dbo.scene_ratings')
)
BEGIN
  CREATE INDEX IX_scene_ratings_scene_user
    ON dbo.scene_ratings (scene_id, user_id);
END
GO

-- Legacy INSTEAD OF INSERT trigger breaks Prisma vnAsset.create (P2025 after insert).
-- Application computes asset_hash in assets.controller.js.
IF EXISTS (
  SELECT 1 FROM sys.triggers
  WHERE name = 'trg_vn_assets_generate_hash'
    AND parent_id = OBJECT_ID('dbo.vn_assets')
)
BEGIN
  DROP TRIGGER dbo.trg_vn_assets_generate_hash;
END
GO

-- novel_reactions: gosto / não gosto (separado de favoritos)
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'novel_reactions' AND schema_id = SCHEMA_ID('dbo'))
BEGIN
  CREATE TABLE dbo.novel_reactions (
    id BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    novel_id BIGINT NOT NULL,
    user_id INT NOT NULL,
    type VARCHAR(10) NOT NULL,
    created_at DATETIME2 NOT NULL CONSTRAINT DF_novel_reactions_created DEFAULT SYSUTCDATETIME(),
    updated_at DATETIME2 NOT NULL CONSTRAINT DF_novel_reactions_updated DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_novel_reactions_novel FOREIGN KEY (novel_id) REFERENCES dbo.visual_novels(id),
    CONSTRAINT FK_novel_reactions_user FOREIGN KEY (user_id) REFERENCES dbo.users(id),
    CONSTRAINT UQ_novel_reactions_novel_user UNIQUE (novel_id, user_id)
  );
END
GO

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = 'IX_novel_reactions_novel_type'
    AND object_id = OBJECT_ID('dbo.novel_reactions')
)
BEGIN
  CREATE INDEX IX_novel_reactions_novel_type ON dbo.novel_reactions (novel_id, type);
END
GO
