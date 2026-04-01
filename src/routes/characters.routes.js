'use strict'

const express = require('express')
const charactersController = require('../controllers/characters.controller')

const novelRouter = express.Router({ mergeParams: true })
novelRouter.get('/', charactersController.listByNovel)
novelRouter.post('/', charactersController.create)

const rootRouter = express.Router()
rootRouter.patch('/:id', charactersController.update)
rootRouter.delete('/:id', charactersController.remove)

module.exports = { novelRouter, rootRouter }
