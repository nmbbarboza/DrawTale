'use strict'
require('dotenv').config()
const { getPrisma } = require('../src/lib/prisma')

async function main() {
  const prisma = getPrisma()

  const tables = await prisma.$queryRaw`
    SELECT name FROM sys.tables
    WHERE schema_id = SCHEMA_ID('dbo')
      AND name IN (
        'communities', 'community_members', 'community_posts',
        'novel_views', 'notifications', 'scene_ratings', 'novel_reactions', '_prisma_migrations'
      )
    ORDER BY name
  `
  console.log('Tables present:', tables)

  const missingCols = await prisma.$queryRaw`
    SELECT missing.table_name, missing.column_name
    FROM (VALUES
      ('users', 'verification_code'),
      ('users', 'mobile_activated_at'),
      ('scenes', 'scene_type'),
      ('scenes', 'width'),
      ('visual_novels', 'local_project_id'),
      ('visual_novels', 'visibility'),
      ('visual_novels', 'tags_json'),
      ('visual_novels', 'reading_structure')
    ) AS missing(table_name, column_name)
    WHERE COL_LENGTH('dbo.' + missing.table_name, missing.column_name) IS NULL
  `
  console.log('Missing columns:', missingCols.length ? missingCols : '(none)')

  try {
    const [c, m, v, n, reactions] = await Promise.all([
      prisma.community.count(),
      prisma.communityMember.count(),
      prisma.novelView.count().catch(() => -1),
      prisma.notification.count().catch(() => -1),
      prisma.novelReaction.count().catch(() => -1),
    ])
    console.log(
      'communities:', c,
      '| members:', m,
      '| novel_views:', v,
      '| notifications:', n,
      '| novel_reactions:', reactions,
    )
  } catch (err) {
    console.log('Model count error:', err.message)
  }

  await prisma.$disconnect()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
