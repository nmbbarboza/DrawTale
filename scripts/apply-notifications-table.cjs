'use strict'
/** Creates notifications table only if novel_views exists but notifications does not. */
require('dotenv').config()
const fs = require('fs')
const path = require('path')
const { getPrisma } = require('../src/lib/prisma')

async function main() {
  const prisma = getPrisma()
  const rows = await prisma.$queryRaw`
    SELECT name FROM sys.tables
    WHERE schema_id = SCHEMA_ID('dbo')
      AND name IN ('novel_views', 'notifications')
  `
  const names = new Set(rows.map((r) => r.name))
  console.log('Present:', [...names])

  if (names.has('notifications')) {
    console.log('notifications already exists — nothing to do')
    await prisma.$disconnect()
    return
  }

  if (!names.has('novel_views')) {
    console.error('novel_views missing — run full migration first')
    process.exit(1)
  }

  const sqlPath = path.join(__dirname, '../sql/add_views_and_notifications.sql')
  const full = fs.readFileSync(sqlPath, 'utf8')
  const notifBlock = full.split('IF OBJECT_ID(\'dbo.notifications\'')[1]
  if (!notifBlock) {
    console.error('Could not parse notifications SQL block')
    process.exit(1)
  }
  const stmt =
    'IF OBJECT_ID(\'dbo.notifications\'' +
    notifBlock.split(/\r?\nGO\r?\n/)[0]

  await prisma.$executeRawUnsafe(stmt)
  console.log('notifications table created')
  await prisma.$disconnect()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
