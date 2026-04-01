'use strict'

const jwt = require('jsonwebtoken')

const ACCESS_SECRET = process.env.JWT_SECRET
const REFRESH_SECRET =
  process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET
const ACCESS_EXPIRES =
  process.env.JWT_ACCESS_EXPIRES_IN ||
  process.env.JWT_ACCESS_EXPIRES ||
  '15m'
const REFRESH_EXPIRES =
  process.env.JWT_REFRESH_EXPIRES_IN ||
  process.env.JWT_REFRESH_EXPIRES ||
  '30d'

function signAccess(payload) {
  if (!ACCESS_SECRET) {
    throw new Error('JWT_SECRET is not configured')
  }
  return jwt.sign(payload, ACCESS_SECRET, { expiresIn: ACCESS_EXPIRES })
}

function signRefresh(payload) {
  if (!REFRESH_SECRET) {
    throw new Error('JWT_REFRESH_SECRET or JWT_SECRET is not configured')
  }
  return jwt.sign(payload, REFRESH_SECRET, { expiresIn: REFRESH_EXPIRES })
}

function verifyAccess(token) {
  if (!ACCESS_SECRET) {
    throw new Error('JWT_SECRET is not configured')
  }
  return jwt.verify(token, ACCESS_SECRET)
}

function verifyRefresh(token) {
  if (!REFRESH_SECRET) {
    throw new Error('JWT_REFRESH_SECRET or JWT_SECRET is not configured')
  }
  return jwt.verify(token, REFRESH_SECRET)
}

module.exports = { signAccess, signRefresh, verifyAccess, verifyRefresh }
