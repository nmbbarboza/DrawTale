'use strict'

const express = require('express')
const router = express.Router()
const {
  authMiddleware,
  optionalAuthMiddleware,
} = require('../middlewares/auth.middleware')
const novelsController = require('../controllers/novels.controller')
const vnRuntimeController = require('../controllers/vnRuntime.controller')
const socialController = require('../controllers/social.controller')

router.get('/', optionalAuthMiddleware, novelsController.getNovels)
router.get('/suggestions', optionalAuthMiddleware, novelsController.getSuggestions)
router.get('/mine', authMiddleware, novelsController.getMyNovels)
router.get('/activity', authMiddleware, novelsController.getMyActivity)
router.post('/publish', authMiddleware, novelsController.publishNovel)
router.post('/:id/publish-check', authMiddleware, novelsController.publishCheck)
router.get('/:id/runtime', optionalAuthMiddleware, vnRuntimeController.getRuntime)
router.get('/:id/runtime/progress', authMiddleware, vnRuntimeController.getProgress)
router.post('/:id/runtime/progress/save', authMiddleware, vnRuntimeController.saveProgress)
router.post('/:id/runtime/progress/load', authMiddleware, vnRuntimeController.loadProgressSlot)
router.post('/:id/runtime/progress/delete', authMiddleware, vnRuntimeController.deleteProgressSlot)
router.post('/:id/view', optionalAuthMiddleware, novelsController.recordView)
router.get('/:id', optionalAuthMiddleware, novelsController.getNovel)
router.get('/:id/comments', optionalAuthMiddleware, socialController.listNovelComments)

router.post('/', authMiddleware, novelsController.createNovel)
router.patch('/:id', authMiddleware, novelsController.updateNovel)
router.delete('/:id', authMiddleware, novelsController.deleteNovel)
router.post('/:id/comments', authMiddleware, socialController.createNovelComment)
router.post('/:id/rate', authMiddleware, socialController.rateNovel)
router.post('/:id/favourite', authMiddleware, socialController.toggleFavourite)

module.exports = router
