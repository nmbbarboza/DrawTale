'use strict'

const express = require('express')

const syncController = require('../controllers/sync.controller')
const upload = require('../middlewares/upload.middleware')

const router = express.Router()

// POST /api/sync/project
router.post('/project', syncController.syncProject)

// POST /api/sync/thumbnail/:slideId
router.post(
  '/thumbnail/:slideId',
  upload.single('thumbnail'),
  syncController.uploadSlideThumbnail,
)

module.exports = router

