'use strict'

const express = require('express')
const router = express.Router()
const { authMiddleware } = require('../middlewares/auth.middleware')
const notificationsController = require('../controllers/notifications.controller')

router.get('/mine', authMiddleware, notificationsController.listMine)
router.get('/unread-count', authMiddleware, notificationsController.unreadCount)
router.patch('/:id/read', authMiddleware, notificationsController.markRead)
router.post('/read-all', authMiddleware, notificationsController.markAllRead)

module.exports = router
