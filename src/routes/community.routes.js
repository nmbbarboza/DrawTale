'use strict'

/** Publicações da comunidade (posts). Grupos/comunidades: `GET/POST /api/communities`. */
const express = require('express')
const router = express.Router()
const { authMiddleware } = require('../middlewares/auth.middleware')
const communityController = require('../controllers/community.controller')

router.get('/posts', communityController.listPosts)
router.post('/posts', authMiddleware, communityController.createPost)
router.patch('/posts/:id', authMiddleware, communityController.updatePost)

module.exports = router
