'use strict'

const express = require('express')
const router = express.Router({ mergeParams: true })
const { authMiddleware } = require('../middlewares/auth.middleware')
const scenesController = require('../controllers/scenes.controller')

router.get('/', scenesController.getScenes)
router.get('/:id/full', scenesController.getSceneFull)
router.get('/:id', scenesController.getScene)
router.post('/', authMiddleware, scenesController.createScene)
router.patch('/:id', authMiddleware, scenesController.updateScene)
router.delete('/:id', authMiddleware, scenesController.deleteScene)

module.exports = router
