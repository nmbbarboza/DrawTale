'use strict'
/**
 * Idempotent patch: novel_reactions (like / dislike, separado de favoritos).
 * Run: node scripts/apply-reactions-schema.cjs
 */
require('dotenv').config()
const { getPrisma } = require('../src/lib/prisma')

const BATCHES = [
  `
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
`,
  `
IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = 'IX_novel_reactions_novel_type'
    AND object_id = OBJECT_ID('dbo.novel_reactions')
)
BEGIN
  CREATE INDEX IX_novel_reactions_novel_type ON dbo.novel_reactions (novel_id, type);
END
`,
]

async function main() {
  const prisma = getPrisma()
  for (const sql of BATCHES) {
    await prisma.$executeRawUnsafe(sql)
  }
  console.log('[db] novel_reactions schema aligned')
  await prisma.$disconnect()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
