'use strict'

const { getPrisma } = require('./prisma')

/** In-memory fallback when DB row insert fails (dev / schema not migrated). */
const memoryRevoked = new Map()
/** @type {Map<number, number>} userId → revoke-all timestamp (ms) */
const memoryRevokeAll = new Map()

/**
 * Add a token JTI to the revocation list.
 * @param {string} jti
 * @param {number} expiresAt Unix seconds
 */
async function revokeToken(jti, expiresAt) {
  if (!jti) return
  const ttlSec = Math.max(1, expiresAt - Math.floor(Date.now() / 1000))
  const expiresAtDate = new Date(expiresAt * 1000)

  memoryRevoked.set(jti, expiresAtDate.getTime())
  setTimeout(() => memoryRevoked.delete(jti), ttlSec * 1000).unref?.()

  try {
    const prisma = getPrisma()
    await prisma.revokedToken.upsert({
      where: { jti },
      create: { jti, expiresAt: expiresAtDate },
      update: { expiresAt: expiresAtDate },
    })
  } catch {
    /* schema may not be migrated yet — memory fallback above */
  }
}

/**
 * @param {string | undefined | null} jti
 * @returns {Promise<boolean>}
 */
async function isTokenRevoked(jti) {
  if (!jti) return false

  const memExp = memoryRevoked.get(jti)
  if (memExp != null) {
    if (memExp > Date.now()) return true
    memoryRevoked.delete(jti)
  }

  try {
    const prisma = getPrisma()
    const row = await prisma.revokedToken.findUnique({ where: { jti } })
    if (!row) return false
    if (row.expiresAt <= new Date()) {
      await prisma.revokedToken.delete({ where: { jti } }).catch(() => {})
      return false
    }
    return true
  } catch {
    return false
  }
}

/**
 * Revoke ALL tokens for a user (logout all devices, password change, ban).
 * @param {number} userId
 */
async function revokeAllUserTokens(userId) {
  const ts = Date.now()
  memoryRevokeAll.set(userId, ts)
  setTimeout(() => memoryRevokeAll.delete(userId), 31 * 24 * 3600 * 1000).unref?.()

  try {
    const prisma = getPrisma()
    await prisma.userRevokeAll.upsert({
      where: { userId },
      create: { userId, revokedAt: new Date(ts) },
      update: { revokedAt: new Date(ts) },
    })
  } catch {
    /* memory fallback */
  }
}

/**
 * @param {number} userId
 * @param {number} tokenIssuedAtMs
 * @returns {Promise<boolean>}
 */
async function wasUserRevokedAfter(userId, tokenIssuedAtMs) {
  const mem = memoryRevokeAll.get(userId)
  if (mem != null && mem > tokenIssuedAtMs) return true

  try {
    const prisma = getPrisma()
    const row = await prisma.userRevokeAll.findUnique({ where: { userId } })
    if (!row) return false
    return row.revokedAt.getTime() > tokenIssuedAtMs
  } catch {
    return false
  }
}

/** Purge expired revoked JTIs (optional maintenance). */
async function purgeExpiredRevokedTokens() {
  try {
    const prisma = getPrisma()
    await prisma.revokedToken.deleteMany({
      where: { expiresAt: { lte: new Date() } },
    })
  } catch {
    /* ignore */
  }
}

module.exports = {
  revokeToken,
  isTokenRevoked,
  revokeAllUserTokens,
  wasUserRevokedAfter,
  purgeExpiredRevokedTokens,
}
