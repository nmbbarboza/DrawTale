'use strict'

const { ApiResponse } = require('../utils/ApiResponse')

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json(ApiResponse.error('Não autenticado', 401))
    }
    if (!roles.includes(req.user.roleName)) {
      return res.status(403).json(
        ApiResponse.error(
          `Acesso negado. Requer role: ${roles.join(' ou ')}`,
          403,
        ),
      )
    }
    next()
  }
}

const requireModerator = requireRole('moderator', 'admin')
const requireAdmin = requireRole('admin')
const requireCreator = requireRole('creator', 'moderator', 'admin')

module.exports = { requireRole, requireModerator, requireAdmin, requireCreator }
