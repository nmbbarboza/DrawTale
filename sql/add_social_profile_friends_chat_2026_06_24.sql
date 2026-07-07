/*
  =============================================================================
  Drawtale — Perfil social, amizades e chat privado
  Data de alteração: 2026-06-24
  =============================================================================

  Secção                          | Para que serve
  --------------------------------|----------------------------------------------
  users.banner_url                | Imagem de capa/banner no perfil do criador
  users.presence_status           | Estado: online | away | offline
  users.last_seen_at              | Última atividade (heartbeat da app)
  friend_requests                 | Pedidos de amizade (pending/accepted/declined)
  friendships                     | Amizades aceites (par único de utilizadores)
  direct_conversations            | Conversa 1:1 entre amigos
  direct_messages                 | Mensagens privadas na conversa

  Idempotente — seguro correr no Query Editor Azure ou via apply-social-schema.cjs
*/

/* ── 2026-06-24: Perfil — banner + presença ───────────────────────────────── */

IF COL_LENGTH('dbo.users', 'banner_url') IS NULL
BEGIN
  ALTER TABLE dbo.users ADD banner_url VARCHAR(255) NULL;
END
GO

IF COL_LENGTH('dbo.users', 'presence_status') IS NULL
BEGIN
  ALTER TABLE dbo.users
    ADD presence_status VARCHAR(20) NOT NULL
      CONSTRAINT DF_users_presence_status DEFAULT 'offline';
END
GO

IF COL_LENGTH('dbo.users', 'last_seen_at') IS NULL
BEGIN
  ALTER TABLE dbo.users ADD last_seen_at DATETIME2 NULL;
END
GO

/* ── 2026-06-24: Pedidos de amizade ─────────────────────────────────────── */

IF OBJECT_ID('dbo.friend_requests', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.friend_requests (
    id BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    sender_id INT NOT NULL,
    receiver_id INT NOT NULL,
    status VARCHAR(20) NOT NULL CONSTRAINT DF_friend_requests_status DEFAULT 'pending',
    created_at DATETIME2 NOT NULL CONSTRAINT DF_friend_requests_created DEFAULT SYSUTCDATETIME(),
    updated_at DATETIME2 NOT NULL CONSTRAINT DF_friend_requests_updated DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_friend_requests_sender FOREIGN KEY (sender_id) REFERENCES dbo.users(id),
    CONSTRAINT FK_friend_requests_receiver FOREIGN KEY (receiver_id) REFERENCES dbo.users(id),
    CONSTRAINT UQ_friend_requests_pair UNIQUE (sender_id, receiver_id),
    CONSTRAINT CK_friend_requests_no_self CHECK (sender_id <> receiver_id)
  );
  CREATE INDEX IX_friend_requests_receiver_status
    ON dbo.friend_requests (receiver_id, status, created_at DESC);
END
GO

/* ── 2026-06-24: Amizades (mutual — seguidor e seguido após aceitar) ──── */

IF OBJECT_ID('dbo.friendships', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.friendships (
    id BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    user_a_id INT NOT NULL,
    user_b_id INT NOT NULL,
    created_at DATETIME2 NOT NULL CONSTRAINT DF_friendships_created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_friendships_user_a FOREIGN KEY (user_a_id) REFERENCES dbo.users(id),
    CONSTRAINT FK_friendships_user_b FOREIGN KEY (user_b_id) REFERENCES dbo.users(id),
    CONSTRAINT UQ_friendships_pair UNIQUE (user_a_id, user_b_id),
    CONSTRAINT CK_friendships_order CHECK (user_a_id < user_b_id)
  );
  CREATE INDEX IX_friendships_user_a ON dbo.friendships (user_a_id);
  CREATE INDEX IX_friendships_user_b ON dbo.friendships (user_b_id);
END
GO

/* ── 2026-06-24: Chat privado entre amigos ─────────────────────────────── */

IF OBJECT_ID('dbo.direct_conversations', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.direct_conversations (
    id VARCHAR(36) NOT NULL PRIMARY KEY,
    user_a_id INT NOT NULL,
    user_b_id INT NOT NULL,
    created_at DATETIME2 NOT NULL CONSTRAINT DF_direct_conversations_created DEFAULT SYSUTCDATETIME(),
    updated_at DATETIME2 NOT NULL CONSTRAINT DF_direct_conversations_updated DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_direct_conversations_user_a FOREIGN KEY (user_a_id) REFERENCES dbo.users(id),
    CONSTRAINT FK_direct_conversations_user_b FOREIGN KEY (user_b_id) REFERENCES dbo.users(id),
    CONSTRAINT UQ_direct_conversations_pair UNIQUE (user_a_id, user_b_id),
    CONSTRAINT CK_direct_conversations_order CHECK (user_a_id < user_b_id)
  );
END
GO

IF OBJECT_ID('dbo.direct_messages', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.direct_messages (
    id BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    conversation_id VARCHAR(36) NOT NULL,
    sender_id INT NOT NULL,
    body NVARCHAR(2000) NOT NULL,
    read_at DATETIME2 NULL,
    created_at DATETIME2 NOT NULL CONSTRAINT DF_direct_messages_created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_direct_messages_conversation
      FOREIGN KEY (conversation_id) REFERENCES dbo.direct_conversations(id) ON DELETE CASCADE,
    CONSTRAINT FK_direct_messages_sender FOREIGN KEY (sender_id) REFERENCES dbo.users(id)
  );
  CREATE INDEX IX_direct_messages_conversation_created
    ON dbo.direct_messages (conversation_id, created_at DESC);
END
GO
