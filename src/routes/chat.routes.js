'use strict'

const express = require('express')
const router = express.Router()
const { authMiddleware } = require('../middlewares/auth.middleware')
const chat = require('../controllers/chat.controller')

router.get('/conversations', authMiddleware, chat.listConversations)
router.get('/with/:userId', authMiddleware, chat.openWithUser)
router.get('/conversations/:conversationId/messages', authMiddleware, chat.listMessages)
router.post('/conversations/:conversationId/messages', authMiddleware, chat.sendMessage)

module.exports = router
