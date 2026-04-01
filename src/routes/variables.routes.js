'use strict'

const express = require('express')
const variablesController = require('../controllers/variables.controller')

const novelRouter = express.Router({ mergeParams: true })
novelRouter.get('/', variablesController.listByNovel)
novelRouter.post('/', variablesController.create)

const rootRouter = express.Router()
rootRouter.patch('/:id', variablesController.update)
rootRouter.delete('/:id', variablesController.remove)

module.exports = { novelRouter, rootRouter }
