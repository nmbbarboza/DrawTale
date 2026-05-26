'use strict'

const express = require('express')
const authController = require('../controllers/auth.controller')
const { authMiddleware } = require('../middlewares/auth.middleware')

const router = express.Router()

router.post('/register', authController.register)
router.post('/login', authController.login)
router.get('/login-challenge/:publicId', authController.getLoginChallengeStatus)
router.post('/refresh', authController.refreshToken)
router.post('/verify-email', authController.verifyEmail)
router.post('/resend-code', authController.resendCode)
router.post(
  '/approve-desktop-login',
  authMiddleware,
  authController.approveDesktopLogin,
)
router.get('/me', authMiddleware, authController.me)

module.exports = router
