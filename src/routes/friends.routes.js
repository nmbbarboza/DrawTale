'use strict'

const express = require('express')
const router = express.Router()
const { authMiddleware } = require('../middlewares/auth.middleware')
const friends = require('../controllers/friends.controller')
const { followRateLimit } = require('../middlewares/rateLimits')

router.get('/', authMiddleware, friends.listFriends)
router.get('/requests', authMiddleware, friends.listIncomingRequests)
router.get('/relation/:userId', authMiddleware, friends.getRelation)
router.post('/request/:userId', authMiddleware, followRateLimit, friends.sendRequest)
router.post('/requests/:requestId/accept', authMiddleware, friends.acceptRequest)
router.post('/requests/:requestId/decline', authMiddleware, friends.declineRequest)
router.delete('/:userId', authMiddleware, friends.removeFriend)

module.exports = router
