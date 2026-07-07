'use strict'

const express = require('express')
const router = express.Router({ mergeParams: true })
const {
  authMiddleware,
  optionalAuthMiddleware,
} = require('../middlewares/auth.middleware')
const scenesController = require('../controllers/scenes.controller')
const {
  assertNovelOwnership,
  assertSceneOwnership,
} = require('../middlewares/assertOwnership')

router.get('/', optionalAuthMiddleware, scenesController.getScenes)
router.get('/:id/full', optionalAuthMiddleware, scenesController.getSceneFull)
router.get('/:id', optionalAuthMiddleware, scenesController.getScene)
router.post(
  '/',
  authMiddleware,
  assertNovelOwnership('novelId'),
  scenesController.createScene,
)
router.patch(
  '/:id',
  authMiddleware,
  assertSceneOwnership('id'),
  scenesController.updateScene,
)
router.delete(
  '/:id',
  authMiddleware,
  assertSceneOwnership('id'),
  scenesController.deleteScene,
)

module.exports = router
