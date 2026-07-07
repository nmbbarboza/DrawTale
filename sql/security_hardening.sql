-- Security hardening: JWT revocation, refresh token rotation, user ban/password invalidation
-- Run against Azure SQL / local MSSQL before deploying backend security update.

IF COL_LENGTH('users', 'password_changed_at') IS NULL
BEGIN
  ALTER TABLE users ADD password_changed_at DATETIME2 NULL;
END
GO

IF COL_LENGTH('users', 'is_banned') IS NULL
BEGIN
  ALTER TABLE users ADD is_banned BIT NOT NULL CONSTRAINT DF_users_is_banned DEFAULT 0;
END
GO

IF OBJECT_ID('refresh_tokens', 'U') IS NULL
BEGIN
  CREATE TABLE refresh_tokens (
    jti          VARCHAR(36)  NOT NULL PRIMARY KEY,
    user_id      INT          NOT NULL,
    expires_at   DATETIME2    NOT NULL,
    created_at   DATETIME2    NOT NULL CONSTRAINT DF_refresh_tokens_created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_refresh_tokens_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE INDEX IX_refresh_tokens_user_id ON refresh_tokens(user_id);
END
GO

IF OBJECT_ID('revoked_tokens', 'U') IS NULL
BEGIN
  CREATE TABLE revoked_tokens (
    jti          VARCHAR(36)  NOT NULL PRIMARY KEY,
    expires_at   DATETIME2    NOT NULL,
    created_at   DATETIME2    NOT NULL CONSTRAINT DF_revoked_tokens_created DEFAULT SYSUTCDATETIME()
  );
END
GO

IF OBJECT_ID('user_revoke_all', 'U') IS NULL
BEGIN
  CREATE TABLE user_revoke_all (
    user_id      INT          NOT NULL PRIMARY KEY,
    revoked_at   DATETIME2    NOT NULL,
    CONSTRAINT FK_user_revoke_all_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
END
GO
