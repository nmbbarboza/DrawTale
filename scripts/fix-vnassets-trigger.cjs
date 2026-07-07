'use strict'
/**
 * vn_assets has an legacy INSTEAD OF INSERT trigger that breaks Prisma create (P2025).
 * The app already sets asset_hash in assets.controller.js — trigger is redundant.
 * Run: node scripts/fix-vnassets-trigger.cjs
 */
require('dotenv').config()
const { getPrisma } = require('../src/lib/prisma')

async function main() {
  const prisma = getPrisma()
  const rows = await prisma.$queryRaw`
    SELECT name FROM sys.triggers
    WHERE parent_id = OBJECT_ID('dbo.vn_assets')
      AND name = 'trg_vn_assets_generate_hash'
  `
  if (!rows.length) {
    console.log('Trigger already removed — nothing to do.')
    await prisma.$disconnect()
    return
  }

  await prisma.$executeRawUnsafe(`
    DROP TRIGGER dbo.trg_vn_assets_generate_hash;
  `)
  console.log('Dropped dbo.trg_vn_assets_generate_hash')

  const left = await prisma.$queryRaw`
    SELECT name FROM sys.triggers WHERE parent_id = OBJECT_ID('dbo.vn_assets')
  `
  console.log('Remaining triggers on vn_assets:', left)

  await prisma.$disconnect()
  console.log('Done.')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
