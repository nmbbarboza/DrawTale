'use strict'

const { verifyAccess } = require('../config/jwt')
const { getPrisma } = require('../lib/prisma')
const { ApiResponse } = require('../utils/ApiResponse')

/**
 * Bearer JWT auth aligned with auth.controller (sub, tokenUse: 'access').
 * Sets req.user with numeric id for sync/controllers.
 */
async function authMiddleware(req, res, next) {
  try {
    const authHeader = req.headers.authorization
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res
        .status(401)
        .json(ApiResponse.error('Token não fornecido', 401))
    }

    const token = authHeader.split(' ')[1]
    const decoded = verifyAccess(token)

    if (decoded.tokenUse != null && decoded.tokenUse !== 'access') {
      return res.status(401).json(ApiResponse.error('Token inválido', 401))
    }

    const rawId = decoded.sub ?? decoded.userId ?? decoded.id
    const userId =
      typeof rawId === 'number' ? rawId : parseInt(String(rawId), 10)
    if (Number.isNaN(userId)) {
      return res.status(401).json(ApiResponse.error('Token inválido', 401))
    }

    const prisma = getPrisma()
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { role: true },
    })

    if (!user) {
      return res
        .status(401)
        .json(ApiResponse.error('Utilizador não encontrado', 401))
    }

    if (!user.isVerified) {
      return res
        .status(403)
        .json(ApiResponse.error('Email não verificado', 403))
    }

    req.user = {
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
      roleName: user.role?.name || 'reader',
      isVerified: user.isVerified,
      originalityScore: user.originalityScore,
    }

    next()
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json(ApiResponse.error('Token expirado', 401))
    }
    if (err.name === 'JsonWebTokenError') {
      return res.status(401).json(ApiResponse.error('Token inválido', 401))
    }
    return res
      .status(500)
      .json(ApiResponse.error('Erro de autenticação', 500))
  }
}

/**
 * When Bearer is present, verifies JWT and sets req.user (same shape as authMiddleware).
 * On missing/invalid/expired token, calls next() without req.user (anonymous).
 * Use for routes that must work for guests but honour ownership when logged in (e.g. GET novel by id).
 */
async function optionalAuthMiddleware(req, _res, next) {
  try {
    const authHeader = req.headers.authorization
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return next()
    }

    const token = authHeader.split(' ')[1]
    let decoded
    try {
      decoded = verifyAccess(token)
    } catch {
      return next()
    }

    if (decoded.tokenUse != null && decoded.tokenUse !== 'access') {
      return next()
    }

    const rawId = decoded.sub ?? decoded.userId ?? decoded.id
    const userId =
      typeof rawId === 'number' ? rawId : parseInt(String(rawId), 10)
    if (Number.isNaN(userId)) {
      return next()
    }

    const prisma = getPrisma()
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { role: true },
    })

    if (!user || !user.isVerified) {
      return next()
    }

    req.user = {
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
      roleName: user.role?.name || 'reader',
      isVerified: user.isVerified,
      originalityScore: user.originalityScore,
    }

    next()
  } catch {
    next()
  }
}

module.exports = { authMiddleware, optionalAuthMiddleware }
