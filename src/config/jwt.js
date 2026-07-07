'use strict'

const {
  generateAccessToken,
  generateRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
} = require('../lib/tokens')

/** @deprecated Use lib/tokens.js directly */
function signAccess(payload) {
  return generateAccessToken({
    id: parseInt(String(payload.sub), 10),
    role: { name: payload.role || 'reader' },
  })
}

/** @deprecated Use lib/tokens.js directly */
function signRefresh(payload) {
  return generateRefreshToken({
    id: parseInt(String(payload.sub), 10),
  })
}

function verifyAccess(token) {
  return verifyAccessToken(token)
}

function verifyRefresh(token) {
  return verifyRefreshToken(token)
}

module.exports = {
  signAccess,
  signRefresh,
  verifyAccess,
  verifyRefresh,
  generateAccessToken,
  generateRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
}
