CREATE TABLE [dbo].[community_posts] (
  [id] BIGINT IDENTITY(1,1) NOT NULL,
  [author_id] INT NOT NULL,
  [novel_id] BIGINT NULL,
  [title] VARCHAR(200) NOT NULL,
  [excerpt] TEXT NULL,
  [cover_image_url] VARCHAR(255) NULL,
  [post_type] VARCHAR(30) NOT NULL CONSTRAINT [community_posts_post_type_df] DEFAULT 'GRAPHIC_NOVEL',
  [status] VARCHAR(30) NOT NULL CONSTRAINT [community_posts_status_df] DEFAULT 'published',
  [created_at] DATETIME2 NOT NULL CONSTRAINT [community_posts_created_at_df] DEFAULT CURRENT_TIMESTAMP,
  [updated_at] DATETIME2 NOT NULL CONSTRAINT [community_posts_updated_at_df] DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT [community_posts_pkey] PRIMARY KEY CLUSTERED ([id])
);

CREATE INDEX [community_posts_status_created_at_id_idx]
  ON [dbo].[community_posts]([status], [created_at], [id]);

CREATE INDEX [community_posts_author_id_created_at_idx]
  ON [dbo].[community_posts]([author_id], [created_at]);

ALTER TABLE [dbo].[community_posts]
  ADD CONSTRAINT [community_posts_author_id_fkey]
  FOREIGN KEY ([author_id]) REFERENCES [dbo].[users]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE [dbo].[community_posts]
  ADD CONSTRAINT [community_posts_novel_id_fkey]
  FOREIGN KEY ([novel_id]) REFERENCES [dbo].[visual_novels]([id]) ON DELETE SET NULL ON UPDATE NO ACTION;
