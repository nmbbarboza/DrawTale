-- CreateTable
CREATE TABLE [dbo].[communities] (
    [id] BIGINT NOT NULL IDENTITY(1,1),
    [name] VARCHAR(100) NOT NULL,
    [description] VARCHAR(500) NULL,
    [avatar_url] VARCHAR(500) NULL,
    [is_public] BIT NOT NULL CONSTRAINT [communities_is_public_df] DEFAULT 1,
    [creator_id] INT NOT NULL,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [communities_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [communities_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[community_members] (
    [id] BIGINT NOT NULL IDENTITY(1,1),
    [community_id] BIGINT NOT NULL,
    [user_id] INT NOT NULL,
    [role] VARCHAR(20) NOT NULL CONSTRAINT [community_members_role_df] DEFAULT 'member',
    [joined_at] DATETIME2 NOT NULL CONSTRAINT [community_members_joined_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [community_members_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [IX_communities_public_created] ON [dbo].[communities]([is_public], [created_at]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [IX_community_members_user_id] ON [dbo].[community_members]([user_id]);

-- CreateIndex
CREATE UNIQUE NONCLUSTERED INDEX [UQ_community_members_community_user] ON [dbo].[community_members]([community_id], [user_id]);

-- AddForeignKey
ALTER TABLE [dbo].[communities] ADD CONSTRAINT [communities_creator_id_fkey] FOREIGN KEY ([creator_id]) REFERENCES [dbo].[users]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[community_members] ADD CONSTRAINT [community_members_community_id_fkey] FOREIGN KEY ([community_id]) REFERENCES [dbo].[communities]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[community_members] ADD CONSTRAINT [community_members_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;
