'use strict'

const { rateLimit, ipKeyGenerator } = require('express-rate-limit')
const { ApiResponse } = require('../utils/ApiResponse')

function limitMessage(msg) {
  return (_req, res) => {
    res.status(429).json({ success: false, error: msg })
  }
}

const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) =>
    ipKeyGenerator(req.ip || req.socket?.remoteAddress || 'unknown'),
  handler: limitMessage(
    'Demasiadas tentativas. Aguarda 15 minutos.',
  ),
})

const publishRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => String(req.user?.id ?? ipKeyGenerator(req.ip)),
  handler: limitMessage(
    'Demasiadas publicações. Tenta mais tarde.',
  ),
})

const followRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => String(req.user?.id ?? ipKeyGenerator(req.ip)),
  handler: limitMessage('Demasiados pedidos. Tenta mais tarde.'),
})

module.exports = {
  authRateLimit,
  publishRateLimit,
  followRateLimit,
}
