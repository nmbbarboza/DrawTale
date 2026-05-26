'use strict'

const jwt = require('jsonwebtoken')
const { getPrisma } = require('../lib/prisma')
const { asyncHandler } = require('../utils/asyncHandler')

function getAccessSecret() {
  const secret = process.env.JWT_SECRET
  if (!secret) {
    const err = new Error('JWT_SECRET is not configured')
    err.statusCode = 500
    throw err
  }
  return secret
}

function parseBearer(req) {
  const h = req.headers.authorization
  if (!h || typeof h !== 'string' || !h.startsWith('Bearer ')) {
    return null
  }
  const t = h.slice(7).trim()
  return t || null
}

/**
 * Verifies access JWT, loads user from Prisma, sets req.user (no passwordHash).
 */
const requireAuth = asyncHandler(async (req, res, next) => {
  const token = parseBearer(req)
  if (!token) {
    return res.status(401).json({ error: 'Authorization required' })
  }

  let payload
  try {
    payload = jwt.verify(token, getAccessSecret())
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' })
  }

  if (payload.tokenUse != null && payload.tokenUse !== 'access') {
    return res.status(401).json({ error: 'Invalid token' })
  }

  const userId =
    typeof payload.sub === 'number' ? payload.sub : parseInt(payload.sub, 10)
  if (Number.isNaN(userId)) {
    return res.status(401).json({ error: 'Invalid token' })
  }

  const user = await getPrisma().user.findUnique({
    where: { id: userId },
    include: { role: true },
  })

  if (!user) {
    return res.status(401).json({ error: 'User not found' })
  }

  const { passwordHash: _omit, ...safe } = user
  req.user = {
    ...safe,
    roleName: user.role?.name || 'reader',
  }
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
