'use strict'

const express = require('express')
const router = express.Router()
const { authMiddleware } = require('../middlewares/auth.middleware')
const { assertOwnership } = require('../middlewares/assertOwnership')
const socialController = require('../controllers/social.controller')

router.delete(
  '/:id',
  authMiddleware,
  assertOwnership('novelComment', 'id', 'userId'),
  socialController.deleteComment,
)
router.post('/:id/like', authMiddleware, socialController.toggleCommentLike)

module.exports = router
