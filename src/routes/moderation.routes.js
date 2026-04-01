'use strict'

const express = require('express')
const router = express.Router()
const { authMiddleware } = require('../middlewares/auth.middleware')
const { requireModerator } = require('../middlewares/role.middleware')

router.get('/queue', authMiddleware, requireModerator, (_req, res) => {
  res.json({
    success: true,
    data: [],
    message: 'Moderation queue (coming soon)',
  })
})

router.get('/reports', authMiddleware, requireModerator, (_req, res) => {
  res.json({
    success: true,
    data: [],
    message: 'Reports (coming soon)',
  })
})

module.exports = router
