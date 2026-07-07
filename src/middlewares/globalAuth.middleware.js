'use strict'

const { verifyAccessToken } = require('../lib/tokens')
const { getPrisma } = require('../lib/prisma')
const {
  isTokenRevoked,
  wasUserRevokedAfter,
} = require('../lib/tokenRevocation')
const { toReqUser } = require('./auth.middleware')
const { asyncHandler } = require('../utils/asyncHandler')

function parseBearer(req) {
  const h = req.headers.authorization
  if (!h || typeof h !== 'string' || !h.startsWith('Bearer ')) {
    return null
  }
  const t = h.slice(7).trim()
  return t || null
}

/**
 * Global gate — same security checks as route-level authMiddleware.
 */
const requireAuth = asyncHandler(async (req, res, next) => {
  const token = parseBearer(req)
  if (!token) {
    return res.status(401).json({ success: false, error: 'Authorization required' })
  }

  let payload
  try {
    payload = verifyAccessToken(token)
  } catch (err) {
    const msg =
      err.name === 'TokenExpiredError' ? 'Token expirado' : 'Token inválido'
    return res.status(401).json({ success: false, error: msg })
  }

  if (payload.tokenUse != null && payload.tokenUse !== 'access') {
    return res.status(401).json({ success: false, error: 'Invalid token' })
  }

  if (payload.jti && (await isTokenRevoked(payload.jti))) {
    return res.status(401).json({ success: false, error: 'Token revogado' })
  }

  const userId = parseInt(String(payload.sub), 10)
  if (Number.isNaN(userId)) {
    return res.status(401).json({ success: false, error: 'Invalid token' })
  }

  const tokenIssuedAtMs = (payload.iat ?? 0) * 1000
  if (await wasUserRevokedAfter(userId, tokenIssuedAtMs)) {
    return res.status(401).json({ success: false, error: 'Token revogado' })
  }

  const user = await getPrisma().user.findUnique({
    where: { id: userId },
    include: { role: true },
  })

  if (!user || user.isBanned) {
    return res.status(401).json({ success: false, error: 'Unauthorized' })
  }

  if (
    user.passwordChangedAt &&
    user.passwordChangedAt.getTime() > tokenIssuedAtMs
  ) {
    return res
      .status(401)
      .json({ success: false, error: 'Token inválido após alteração de password' })
  }

  req.user = toReqUser(user)
  req.token = payload
  next()
})

/**
 * Skips auth for public API paths (auth, health, read-only catalogue).
 */
function skipAuthForApiAuthRoutes(req, res, next) {
  let pathOnly = req.originalUrl.split('?')[0]
  if (pathOnly.length > 1 && pathOnly.endsWith('/')) {
    pathOnly = pathOnly.slice(0, -1)
  }
  if (pathOnly.startsWith('/api/auth/')) {
    return next()
  }
  if (pathOnly === '/api/health') {
    return next()
  }
  if (req.method === 'GET') {
    if (pathOnly === '/api/novels') {
      return next()
    }
    if (pathOnly === '/api/community/posts') {
      return next()
    }
    if (pathOnly === '/api/communities') {
      return next()
    }
    const novelOne = pathOnly.match(/^\/api\/novels\/([^/]+)$/)
    if (novelOne && novelOne[1] !== 'mine') {
      return next()
    }
    if (/^\/api\/novels\/[^/]+\/runtime$/.test(pathOnly)) {
      return next()
    }
    if (/^\/api\/novels\/[^/]+\/comments$/.test(pathOnly)) {
      return next()
    }
    const userProfile = pathOnly.match(/^\/api\/users\/([^/]+)$/)
    if (userProfile && userProfile[1] !== 'me') {
      return next()
    }
    if (/^\/api\/users\/[^/]+\/profile$/.test(pathOnly)) {
      return next()
    }
    if (/^\/api\/users\/[^/]+\/novels$/.test(pathOnly)) {
      return next()
    }
    if (/^\/api\/scenes\/[^/]+$/.test(pathOnly)) {
      return next()
    }
    if (/^\/api\/novels\/[^/]+\/scenes$/.test(pathOnly)) {
      return next()
    }
    if (/^\/api\/novels\/[^/]+\/scenes\/[^/]+\/full$/.test(pathOnly)) {
      return next()
    }
    if (/^\/api\/novels\/[^/]+\/scenes\/[^/]+$/.test(pathOnly)) {
      return next()
    }
  }
  return requireAuth(req, res, next)
}

module.exports = {
  requireAuth,
  skipAuthForApiAuthRoutes,
}
