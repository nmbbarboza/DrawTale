'use strict'
/**
 * Idempotent patch: reading_structure + scene_ratings (ratings per obra/capítulo).
 * Run: node scripts/apply-ratings-schema.cjs
 */
require('dotenv').config()
const { getPrisma } = require('../src/lib/prisma')

const BATCHES = [
  `
IF COL_LENGTH('dbo.visual_novels', 'reading_structure') IS NULL
BEGIN
  ALTER TABLE dbo.visual_novels
    ADD reading_structure VARCHAR(20) NOT NULL
      CONSTRAINT DF_visual_novels_reading_structure DEFAULT 'continuous';
END
`,
  `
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
`,
  `
IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = 'IX_scene_ratings_scene_user'
    AND object_id = OBJECT_ID('dbo.scene_ratings')
)
BEGIN
  CREATE INDEX IX_scene_ratings_scene_user
    ON dbo.scene_ratings (scene_id, user_id);
END
`,
]

async function main() {
  const prisma = getPrisma()
  console.log('Applying ratings schema patch…')

  for (let i = 0; i < BATCHES.length; i += 1) {
    await prisma.$executeRawUnsafe(BATCHES[i])
    console.log(`  batch ${i + 1}/${BATCHES.length} OK`)
  }

  const verify = await prisma.$queryRaw`
    SELECT
      COL_LENGTH('dbo.visual_novels', 'reading_structure') AS reading_structure_col,
      CASE WHEN OBJECT_ID('dbo.scene_ratings', 'U') IS NOT NULL THEN 1 ELSE 0 END AS scene_ratings_table
  `
  console.log('Verify:', verify)

  await prisma.$disconnect()
  console.log('Done.')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
