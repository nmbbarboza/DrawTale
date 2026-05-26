-- Drawtale: ativação por código (app) + desafio de login no Studio.
-- Executar no Azure SQL (Query Editor ou ssms) antes de `npx prisma generate`.
-- Idempotente onde possível.

IF COL_LENGTH('dbo.users', 'mobile_activated_at') IS NULL
BEGIN
  ALTER TABLE dbo.users ADD mobile_activated_at DATETIME2 NULL;
END
GO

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
  CREATE INDEX IX_dlc_user_pending ON dbo.desktop_login_challenges (user_id) WHERE used_at IS NULL;
END
GO
