'use strict'

const express = require('express')
const router = express.Router()
const { authMiddleware } = require('../middlewares/auth.middleware')
const socialController = require('../controllers/social.controller')

router.delete('/:id', authMiddleware, socialController.deleteComment)
router.post('/:id/like', authMiddleware, socialController.toggleCommentLike)

module.exports = router
