'use strict'
/**
 * Idempotent patch: parent_id on post_comments (threaded replies).
 * Run: node scripts/apply-community-comment-replies.cjs
 */
require('dotenv').config()
const { getPrisma } = require('../src/lib/prisma')

const BATCHES = [
  `
IF COL_LENGTH('dbo.post_comments', 'parent_id') IS NULL
BEGIN
  ALTER TABLE dbo.post_comments ADD parent_id BIGINT NULL;
END
`,
  `
IF NOT EXISTS (
  SELECT 1 FROM sys.foreign_keys
  WHERE name = 'post_comments_parent_id_fkey'
    AND parent_object_id = OBJECT_ID('dbo.post_comments')
)
BEGIN
  ALTER TABLE dbo.post_comments
    ADD CONSTRAINT post_comments_parent_id_fkey
    FOREIGN KEY (parent_id) REFERENCES dbo.post_comments(id)
    ON DELETE NO ACTION ON UPDATE NO ACTION;
END
`,
  `
IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = 'IX_post_comments_parent'
    AND object_id = OBJECT_ID('dbo.post_comments')
)
BEGIN
  CREATE INDEX IX_post_comments_parent ON dbo.post_comments (parent_id);
END
`,
]

async function main() {
  const prisma = getPrisma()
  for (const sql of BATCHES) {
    await prisma.$executeRawUnsafe(sql)
  }
  console.log('[db] post_comments.parent_id schema aligned')
  await prisma.$disconnect()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
