'use strict'

const express = require('express')
const router = express.Router()
const {
  authMiddleware,
  optionalAuthMiddleware,
} = require('../middlewares/auth.middleware')
const communitiesController = require('../controllers/communities.controller')

router.get('/mine', authMiddleware, communitiesController.getMyCommunities)
router.post('/', authMiddleware, communitiesController.createCommunity)
router.get('/:id/members', authMiddleware, communitiesController.getMembers)
router.post('/:id/join', authMiddleware, communitiesController.joinCommunity)
router.post('/:id/leave', authMiddleware, communitiesController.leaveCommunity)
router.delete('/:id', authMiddleware, communitiesController.deleteCommunity)
router.get('/', optionalAuthMiddleware, communitiesController.getPublicCommunities)

module.exports = router
