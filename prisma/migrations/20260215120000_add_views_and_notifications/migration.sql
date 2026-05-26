-- Novel views + in-app notifications (2026-02-15)

CREATE TABLE [dbo].[novel_views] (
    [id] BIGINT NOT NULL IDENTITY(1,1),
    [novel_id] BIGINT NOT NULL,
    [user_id] INT NULL,
    [viewer_key] VARCHAR(128) NOT NULL,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [novel_views_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [novel_views_pkey] PRIMARY KEY CLUSTERED ([id])
);

CREATE NONCLUSTERED INDEX [IX_novel_views_novel_created] ON [dbo].[novel_views]([novel_id], [created_at] DESC);
CREATE NONCLUSTERED INDEX [IX_novel_views_novel_viewer] ON [dbo].[novel_views]([novel_id], [viewer_key]);

ALTER TABLE [dbo].[novel_views] ADD CONSTRAINT [novel_views_novel_id_fkey] FOREIGN KEY ([novel_id]) REFERENCES [dbo].[visual_novels]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE [dbo].[novel_views] ADD CONSTRAINT [novel_views_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

CREATE TABLE [dbo].[notifications] (
    [id] BIGINT NOT NULL IDENTITY(1,1),
    [user_id] INT NOT NULL,
    [type] VARCHAR(30) NOT NULL,
    [title] VARCHAR(200) NULL,
    [message] VARCHAR(500) NOT NULL,
    [novel_id] BIGINT NULL,
    [actor_id] INT NULL,
    [community_id] BIGINT NULL,
    [reference_id] VARCHAR(80) NULL,
    [read_at] DATETIME2 NULL,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [notifications_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [notifications_pkey] PRIMARY KEY CLUSTERED ([id])
);

CREATE NONCLUSTERED INDEX [IX_notifications_user_read_created] ON [dbo].[notifications]([user_id], [read_at], [created_at] DESC);
CREATE UNIQUE NONCLUSTERED INDEX [UQ_notifications_user_reference] ON [dbo].[notifications]([user_id], [reference_id]) WHERE [reference_id] IS NOT NULL;

ALTER TABLE [dbo].[notifications] ADD CONSTRAINT [notifications_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE [dbo].[notifications] ADD CONSTRAINT [notifications_actor_id_fkey] FOREIGN KEY ([actor_id]) REFERENCES [dbo].[users]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[notifications] ADD CONSTRAINT [notifications_novel_id_fkey] FOREIGN KEY ([novel_id]) REFERENCES [dbo].[visual_novels]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[notifications] ADD CONSTRAINT [notifications_community_id_fkey] FOREIGN KEY ([community_id]) REFERENCES [dbo].[communities]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
