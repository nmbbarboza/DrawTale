'use strict'
require('dotenv').config()
const { getPrisma } = require('../src/lib/prisma')

async function main() {
  const prisma = getPrisma()

  const verify = await prisma.$queryRaw`
    SELECT
      COL_LENGTH('dbo.visual_novels', 'reading_structure') AS reading_structure_col,
      CASE WHEN OBJECT_ID('dbo.scene_ratings', 'U') IS NOT NULL THEN 1 ELSE 0 END AS scene_ratings_ok,
      CASE WHEN OBJECT_ID('dbo.novel_reactions', 'U') IS NOT NULL THEN 1 ELSE 0 END AS novel_reactions_ok,
      CASE WHEN EXISTS (
        SELECT 1 FROM sys.triggers
        WHERE name = 'trg_vn_assets_generate_hash'
          AND parent_id = OBJECT_ID('dbo.vn_assets')
      ) THEN 0 ELSE 1 END AS vnassets_trigger_removed
  `

  const counts = await prisma.$queryRaw`
    SELECT
      (SELECT COUNT(*) FROM dbo.novel_reactions) AS reactions,
      (SELECT COUNT(*) FROM dbo.novel_favorites) AS favorites,
      (SELECT COUNT(*) FROM dbo.novel_ratings) AS ratings,
      (SELECT COUNT(*) FROM dbo.scene_ratings) AS scene_ratings
  `

  let prismaReaction = 'ok'
  try {
    await prisma.novelReaction.count()
  } catch (err) {
    prismaReaction = err.message
  }

  console.log('Schema verify:', verify[0])
  console.log('Row counts:', counts[0])
  console.log('Prisma novelReaction:', prismaReaction)

  const ok =
    verify[0].reading_structure_col != null &&
    verify[0].scene_ratings_ok === 1 &&
    verify[0].novel_reactions_ok === 1 &&
    verify[0].vnassets_trigger_removed === 1 &&
    prismaReaction === 'ok'

  console.log(ok ? '\n✓ All recent schema checks passed' : '\n✗ Some checks failed')

  await prisma.$disconnect()
  process.exit(ok ? 0 : 1)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
