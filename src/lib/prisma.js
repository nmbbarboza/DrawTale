'use strict'

const { PrismaMssql } = require('@prisma/adapter-mssql')
const { PrismaClient } = require('@prisma/client')

const globalForPrisma = globalThis

/**
 * O adapter @prisma/adapter-mssql repete loginTimeout/connectTimeout no config do
 * `mssql`/`tedious`, onde o valor é em milissegundos. Muitas connection strings
 * JDBC usam segundos (ex.: loginTimeout=30 → 30s). Se deixares 30, o erro típico é
 * "Failed to connect … in 30ms". Valores menores que 1000 assumimos segundos e passamos a ms.
 * @param {string} url
 */
function normalizeMssqlTimeoutUnits(url) {
  if (typeof url !== 'string' || !url.startsWith('sqlserver://')) {
    return url
  }
  return url.replace(
    /(;|^)(loginTimeout|connectTimeout)=(\d+)(?=;|$)/gi,
    (full, sep, key, numStr) => {
      const n = parseInt(numStr, 10)
      if (Number.isNaN(n) || n <= 0) return full
      const ms = n < 1000 ? n * 1000 : n
      return `${sep}${key}=${ms}`
    },
  )
}

function createPrismaClient() {
  const raw = process.env.DATABASE_URL
  if (!raw) {
    const err = new Error(
      'DATABASE_URL is not set. Required for database access.',
    )
    err.statusCode = 503
    throw err
  }

  const url = normalizeMssqlTimeoutUnits(raw)
  const adapter = new PrismaMssql(url)
  return new PrismaClient({
    adapter,
    log:
      process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
  })
}

function getPrisma() {
  if (!globalForPrisma._prisma) {
    globalForPrisma._prisma = createPrismaClient()
  }
  return globalForPrisma._prisma
}

module.exports = { getPrisma }
