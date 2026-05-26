'use strict'

const express = require('express')
const router = express.Router({ mergeParams: true })
const {
  authMiddleware,
  optionalAuthMiddleware,
} = require('../middlewares/auth.middleware')
const scenesController = require('../controllers/scenes.controller')

router.get('/', optionalAuthMiddleware, scenesController.getScenes)
router.get('/:id/full', optionalAuthMiddleware, scenesController.getSceneFull)
router.get('/:id', optionalAuthMiddleware, scenesController.getScene)
router.post('/', authMiddleware, scenesController.createScene)
router.patch('/:id', authMiddleware, scenesController.updateScene)
router.delete('/:id', authMiddleware, scenesController.deleteScene)

module.exports = router
