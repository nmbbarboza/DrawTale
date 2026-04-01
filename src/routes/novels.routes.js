'use strict'

const express = require('express')
const router = express.Router()
const {
  authMiddleware,
  optionalAuthMiddleware,
} = require('../middlewares/auth.middleware')
const novelsController = require('../controllers/novels.controller')

router.get('/', novelsController.getNovels)
router.get('/mine', authMiddleware, novelsController.getMyNovels)
router.get('/:id', optionalAuthMiddleware, novelsController.getNovel)

router.post('/', authMiddleware, novelsController.createNovel)
router.patch('/:id', authMiddleware, novelsController.updateNovel)
router.delete('/:id', authMiddleware, novelsController.deleteNovel)

module.exports = router
