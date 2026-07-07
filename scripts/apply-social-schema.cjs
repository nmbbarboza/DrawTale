'use strict'
/**
 * Idempotent patch: perfil social (banner, presença, amizades, chat).
 * SQL fonte: sql/add_social_profile_friends_chat_2026_06_24.sql
 * Run: node scripts/apply-social-schema.cjs
 */
require('dotenv').config()
const fs = require('node:fs')
const path = require('node:path')
const { getPrisma } = require('../src/lib/prisma')

async function main() {
  const sqlPath = path.join(__dirname, '../sql/add_social_profile_friends_chat_2026_06_24.sql')
  const raw = fs.readFileSync(sqlPath, 'utf8')
  const batches = raw
    .split(/\bGO\b/i)
    .map((s) => s.replace(/\/\*[\s\S]*?\*\//g, '').trim())
    .filter((s) => s.length > 0)

  const prisma = getPrisma()
  for (const sql of batches) {
    await prisma.$executeRawUnsafe(sql)
  }
  console.log('[db] social schema applied (2026-06-24)')
}

main()
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
  .finally(async () => {
    const { getPrisma } = require('../src/lib/prisma')
    await getPrisma().$disconnect().catch(() => {})
  })
