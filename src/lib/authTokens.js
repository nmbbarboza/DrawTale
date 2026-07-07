'use strict'

const { getPrisma } = require('./prisma')
const {
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
} = require('./tokens')

/**
 * Issue access + refresh tokens; persist refresh JTI for rotation/reuse detection.
 * @param {import('@prisma/client').User & { role?: { name: string } }} user
 * @returns {Promise<{ accessToken: string, refreshToken: string }>}
 */
async function issueTokenPair(user) {
  const accessToken = generateAccessToken(user)
  const refreshToken = generateRefreshToken(user)
  const payload = verifyRefreshToken(refreshToken)

  const prisma = getPrisma()
  try {
    await prisma.refreshToken.create({
      data: {
        jti: payload.jti,
        userId: user.id,
        expiresAt: new Date(payload.exp * 1000),
      },
    })
  } catch {
    /* table may not exist yet — tokens still work until rotation is required */
  }

  return { accessToken, refreshToken }
}

/**
 * Delete all refresh tokens for user (logout, password change).
 * @param {number} userId
 */
async function clearUserRefreshTokens(userId) {
  try {
    const prisma = getPrisma()
    await prisma.refreshToken.deleteMany({ where: { userId } })
  } catch {
    /* ignore */
  }
}

module.exports = { issueTokenPair, clearUserRefreshTokens }
