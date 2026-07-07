-- Extend communities for genre-based forums
ALTER TABLE [dbo].[communities] ADD [slug] VARCHAR(80) NULL;
ALTER TABLE [dbo].[communities] ADD [genre] VARCHAR(50) NULL;
ALTER TABLE [dbo].[communities] ADD [cover_url] VARCHAR(500) NULL;
ALTER TABLE [dbo].[communities] ADD [icon_url] VARCHAR(500) NULL;
ALTER TABLE [dbo].[communities] ADD [updated_at] DATETIME2 NOT NULL CONSTRAINT [communities_updated_at_df] DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE [dbo].[communities] ALTER COLUMN [creator_id] INT NULL;

CREATE UNIQUE NONCLUSTERED INDEX [communities_slug_key] ON [dbo].[communities]([slug]) WHERE [slug] IS NOT NULL;
CREATE NONCLUSTERED INDEX [IX_communities_genre] ON [dbo].[communities]([genre]);
CREATE NONCLUSTERED INDEX [IX_communities_slug] ON [dbo].[communities]([slug]);

-- Forum posts inside communities
CREATE TABLE [dbo].[community_forum_posts] (
    [id] BIGINT NOT NULL IDENTITY(1,1),
    [community_id] BIGINT NOT NULL,
    [author_id] INT NOT NULL,
    [title] VARCHAR(200) NOT NULL,
    [body] NVARCHAR(MAX) NOT NULL,
    [image_url] VARCHAR(500) NULL,
    [like_count] INT NOT NULL CONSTRAINT [community_forum_posts_like_count_df] DEFAULT 0,
    [is_pinned] BIT NOT NULL CONSTRAINT [community_forum_posts_is_pinned_df] DEFAULT 0,
    [is_locked] BIT NOT NULL CONSTRAINT [community_forum_posts_is_locked_df] DEFAULT 0,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [community_forum_posts_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL CONSTRAINT [community_forum_posts_updated_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [community_forum_posts_pkey] PRIMARY KEY CLUSTERED ([id])
);

CREATE TABLE [dbo].[post_comments] (
    [id] BIGINT NOT NULL IDENTITY(1,1),
    [post_id] BIGINT NOT NULL,
    [author_id] INT NOT NULL,
    [body] VARCHAR(2000) NOT NULL,
    [like_count] INT NOT NULL CONSTRAINT [post_comments_like_count_df] DEFAULT 0,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [post_comments_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL CONSTRAINT [post_comments_updated_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [post_comments_pkey] PRIMARY KEY CLUSTERED ([id])
);

CREATE TABLE [dbo].[post_likes] (
    [id] BIGINT NOT NULL IDENTITY(1,1),
    [post_id] BIGINT NOT NULL,
    [user_id] INT NOT NULL,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [post_likes_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [post_likes_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [UQ_post_likes_post_user] UNIQUE NONCLUSTERED ([post_id], [user_id])
);

CREATE TABLE [dbo].[post_comment_likes] (
    [id] BIGINT NOT NULL IDENTITY(1,1),
    [comment_id] BIGINT NOT NULL,
    [user_id] INT NOT NULL,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [post_comment_likes_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [post_comment_likes_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [UQ_post_comment_likes_comment_user] UNIQUE NONCLUSTERED ([comment_id], [user_id])
);

CREATE NONCLUSTERED INDEX [IX_community_forum_posts_community_created] ON [dbo].[community_forum_posts]([community_id], [created_at] DESC);
CREATE NONCLUSTERED INDEX [IX_community_forum_posts_author] ON [dbo].[community_forum_posts]([author_id]);
CREATE NONCLUSTERED INDEX [IX_post_comments_post_created] ON [dbo].[post_comments]([post_id], [created_at]);

ALTER TABLE [dbo].[community_forum_posts] ADD CONSTRAINT [community_forum_posts_community_id_fkey] FOREIGN KEY ([community_id]) REFERENCES [dbo].[communities]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE [dbo].[community_forum_posts] ADD CONSTRAINT [community_forum_posts_author_id_fkey] FOREIGN KEY ([author_id]) REFERENCES [dbo].[users]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[post_comments] ADD CONSTRAINT [post_comments_post_id_fkey] FOREIGN KEY ([post_id]) REFERENCES [dbo].[community_forum_posts]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE [dbo].[post_comments] ADD CONSTRAINT [post_comments_author_id_fkey] FOREIGN KEY ([author_id]) REFERENCES [dbo].[users]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[post_likes] ADD CONSTRAINT [post_likes_post_id_fkey] FOREIGN KEY ([post_id]) REFERENCES [dbo].[community_forum_posts]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE [dbo].[post_likes] ADD CONSTRAINT [post_likes_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[post_comment_likes] ADD CONSTRAINT [post_comment_likes_comment_id_fkey] FOREIGN KEY ([comment_id]) REFERENCES [dbo].[post_comments]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE [dbo].[post_comment_likes] ADD CONSTRAINT [post_comment_likes_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
