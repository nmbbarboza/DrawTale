'use strict'

const express = require('express')
const router = express.Router()
const {
  authMiddleware,
  optionalAuthMiddleware,
} = require('../middlewares/auth.middleware')
const { assertNovelOwnership } = require('../middlewares/assertOwnership')
const { validate } = require('../middlewares/validate')
const { publishRateLimit } = require('../middlewares/rateLimits')
const {
  CreateNovelSchema,
  UpdateNovelSchema,
  PublishNovelSchema,
} = require('../schemas/novel.schema')
const novelsController = require('../controllers/novels.controller')
const vnRuntimeController = require('../controllers/vnRuntime.controller')
const socialController = require('../controllers/social.controller')

router.get('/', optionalAuthMiddleware, novelsController.getNovels)
router.get('/suggestions', optionalAuthMiddleware, novelsController.getSuggestions)
router.get('/mine', authMiddleware, novelsController.getMyNovels)
router.get('/activity', authMiddleware, novelsController.getMyActivity)
router.post(
  '/publish',
  publishRateLimit,
  authMiddleware,
  validate(PublishNovelSchema),
  novelsController.publishNovel,
)
router.post(
  '/:id/publish-check',
  authMiddleware,
  assertNovelOwnership('id'),
  novelsController.publishCheck,
)
router.get('/:id/runtime', optionalAuthMiddleware, vnRuntimeController.getRuntime)
router.get('/:id/runtime/progress', authMiddleware, vnRuntimeController.getProgress)
router.post('/:id/runtime/progress/save', authMiddleware, vnRuntimeController.saveProgress)
router.post('/:id/runtime/progress/load', authMiddleware, vnRuntimeController.loadProgressSlot)
router.post('/:id/runtime/progress/delete', authMiddleware, vnRuntimeController.deleteProgressSlot)
router.post('/:id/view', optionalAuthMiddleware, novelsController.recordView)
router.get('/:id', optionalAuthMiddleware, novelsController.getNovel)
router.get('/:id/comments', optionalAuthMiddleware, socialController.listNovelComments)

router.post(
  '/',
  authMiddleware,
  validate(CreateNovelSchema),
  novelsController.createNovel,
)
router.patch(
  '/:id',
  authMiddleware,
  assertNovelOwnership('id'),
  validate(UpdateNovelSchema),
  novelsController.updateNovel,
)
router.delete(
  '/:id',
  authMiddleware,
  assertNovelOwnership('id'),
  novelsController.deleteNovel,
)
router.post('/:id/comments', authMiddleware, socialController.createNovelComment)
router.post('/:id/scenes/:sceneId/rate', authMiddleware, socialController.rateScene)
router.post('/:id/rate', authMiddleware, socialController.rateNovel)
router.post('/:id/like', authMiddleware, socialController.toggleNovelLike)
router.post('/:id/dislike', authMiddleware, socialController.toggleNovelDislike)
router.post('/:id/favourite', authMiddleware, socialController.toggleFavourite)

module.exports = router
