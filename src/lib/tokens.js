'use strict'

const crypto = require('node:crypto')
const jwt = require('jsonwebtoken')

const ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET || process.env.JWT_SECRET
const REFRESH_SECRET =
  process.env.JWT_REFRESH_SECRET ||
  process.env.JWT_ACCESS_SECRET ||
  process.env.JWT_SECRET

const ACCESS_EXPIRES =
  process.env.JWT_ACCESS_EXPIRES_IN ||
  process.env.JWT_ACCESS_EXPIRES ||
  process.env.JWT_EXPIRES_IN ||
  '15m'
const REFRESH_EXPIRES =
  process.env.JWT_REFRESH_EXPIRES_IN ||
  process.env.JWT_REFRESH_EXPIRES ||
  '32d'

const JWT_ISSUER = 'drawtale'
const JWT_AUDIENCE = 'drawtale-api'

function assertSecrets() {
  if (!ACCESS_SECRET) {
    throw new Error('JWT_ACCESS_SECRET (or JWT_SECRET) is not configured')
  }
  if (!REFRESH_SECRET) {
    throw new Error('JWT_REFRESH_SECRET is not configured')
  }
  if (
    process.env.NODE_ENV === 'production' &&
    (ACCESS_SECRET.length < 32 || REFRESH_SECRET.length < 32)
  ) {
    throw new Error('JWT secrets must be at least 32 chars in production')
  }
}

function userRoleName(user) {
  return user.role?.name || user.roleName || 'reader'
}

function generateAccessToken(user) {
  assertSecrets()
  return jwt.sign(
    {
      sub: String(user.id),
      role: userRoleName(user),
      jti: crypto.randomUUID(),
      tokenUse: 'access',
    },
    ACCESS_SECRET,
    {
      algorithm: 'HS256',
      expiresIn: ACCESS_EXPIRES,
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    },
  )
}

function generateRefreshToken(user) {
  assertSecrets()
  return jwt.sign(
    {
      sub: String(user.id),
      jti: crypto.randomUUID(),
      tokenUse: 'refresh',
    },
    REFRESH_SECRET,
    {
      algorithm: 'HS256',
      expiresIn: REFRESH_EXPIRES,
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    },
  )
}

function verifyAccessToken(token) {
  assertSecrets()
  return jwt.verify(token, ACCESS_SECRET, {
    algorithms: ['HS256'],
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  })
}

function verifyRefreshToken(token) {
  assertSecrets()
  return jwt.verify(token, REFRESH_SECRET, {
    algorithms: ['HS256'],
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  })
}

function decodeTokenUnsafe(token) {
  return jwt.decode(token)
}

module.exports = {
  generateAccessToken,
  generateRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  decodeTokenUnsafe,
  JWT_ISSUER,
  JWT_AUDIENCE,
}
