'use strict'

const { verifyAccessToken } = require('../lib/tokens')
const { getPrisma } = require('../lib/prisma')
const {
  isTokenRevoked,
  wasUserRevokedAfter,
} = require('../lib/tokenRevocation')
const { ApiResponse } = require('../utils/ApiResponse')

/**
 * Safe public user shape — never expose passwordHash, verification codes, etc.
 * @param {import('@prisma/client').User & { role?: { id: number, name: string } }} user
 */
function toReqUser(user) {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    roleName: user.role?.name || 'reader',
    isVerified: user.isVerified,
    originalityScore: user.originalityScore,
    isBanned: Boolean(user.isBanned),
  }
}

/**
 * Bearer JWT auth — validates signature, expiry, revocation, user state.
 */
async function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization
  if (!authHeader?.startsWith('Bearer ')) {
    return res
      .status(401)
      .json(ApiResponse.error('Unauthorized', 401))
  }

  const token = authHeader.slice(7).trim()
  if (!token) {
    return res
      .status(401)
      .json(ApiResponse.error('Unauthorized', 401))
  }

  let payload
  try {
    payload = verifyAccessToken(token)
  } catch (err) {
    const msg =
      err.name === 'TokenExpiredError' ? 'Token expirado' : 'Token inválido'
    return res.status(401).json(ApiResponse.error(msg, 401))
  }

  if (payload.tokenUse != null && payload.tokenUse !== 'access') {
    return res.status(401).json(ApiResponse.error('Token inválido', 401))
  }

  if (payload.jti && (await isTokenRevoked(payload.jti))) {
    return res.status(401).json(ApiResponse.error('Token revogado', 401))
  }

  const userId = parseInt(String(payload.sub), 10)
  if (Number.isNaN(userId)) {
    return res.status(401).json(ApiResponse.error('Token inválido', 401))
  }

  const tokenIssuedAtMs = (payload.iat ?? 0) * 1000
  if (await wasUserRevokedAfter(userId, tokenIssuedAtMs)) {
    return res.status(401).json(ApiResponse.error('Token revogado', 401))
  }

  const prisma = getPrisma()
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { role: true },
  })

  if (!user || user.isBanned) {
    return res.status(401).json(ApiResponse.error('Unauthorized', 401))
  }

  if (!user.isVerified) {
    return res
      .status(403)
      .json(ApiResponse.error('Email não verificado', 403))
  }

  if (user.passwordChangedAt) {
    if (user.passwordChangedAt.getTime() > tokenIssuedAtMs) {
      return res
        .status(401)
        .json(
          ApiResponse.error(
            'Token inválido após alteração de password',
            401,
          ),
        )
    }
  }

  req.user = toReqUser(user)
  req.token = payload
  next()
}

/**
 * Optional auth — public routes that behave differently when logged in.
 */
async function optionalAuthMiddleware(req, _res, next) {
  const authHeader = req.headers.authorization
  if (!authHeader?.startsWith('Bearer ')) return next()

  const token = authHeader.slice(7).trim()
  if (!token) return next()

  try {
    const payload = verifyAccessToken(token)
    if (payload.tokenUse != null && payload.tokenUse !== 'access') {
      return next()
    }
    if (payload.jti && (await isTokenRevoked(payload.jti))) {
      return next()
    }

    const userId = parseInt(String(payload.sub), 10)
    if (Number.isNaN(userId)) return next()

    const tokenIssuedAtMs = (payload.iat ?? 0) * 1000
    if (await wasUserRevokedAfter(userId, tokenIssuedAtMs)) {
      return next()
    }

    const prisma = getPrisma()
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { role: true },
    })

    if (!user || user.isBanned || !user.isVerified) return next()

    if (
      user.passwordChangedAt &&
      user.passwordChangedAt.getTime() > tokenIssuedAtMs
    ) {
      return next()
    }

    req.user = toReqUser(user)
    req.token = payload
  } catch {
    /* anonymous */
  }
  next()
}

module.exports = { authMiddleware, optionalAuthMiddleware, toReqUser }
