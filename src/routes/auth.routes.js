'use strict'

const express = require('express')
const authController = require('../controllers/auth.controller')
const { authMiddleware } = require('../middlewares/auth.middleware')
const { validate } = require('../middlewares/validate')
const { authRateLimit } = require('../middlewares/rateLimits')
const {
  RegisterSchema,
  LoginSchema,
  VerifyEmailSchema,
  ResendCodeSchema,
  RefreshTokenSchema,
  ChangePasswordSchema,
  ApproveDesktopLoginSchema,
} = require('../schemas/auth.schema')

const router = express.Router()

router.post(
  '/register',
  authRateLimit,
  validate(RegisterSchema),
  authController.register,
)
router.post(
  '/login',
  authRateLimit,
  validate(LoginSchema),
  authController.login,
)
router.get(
  '/login-challenge/:publicId',
  authController.getLoginChallengeStatus,
)
router.post(
  '/refresh',
  authRateLimit,
  validate(RefreshTokenSchema),
  authController.refreshToken,
)
router.post(
  '/verify-email',
  authRateLimit,
  validate(VerifyEmailSchema),
  authController.verifyEmail,
)
router.post(
  '/resend-code',
  authRateLimit,
  validate(ResendCodeSchema),
  authController.resendCode,
)
router.post(
  '/approve-desktop-login',
  authMiddleware,
  validate(ApproveDesktopLoginSchema),
  authController.approveDesktopLogin,
)
router.get('/me', authMiddleware, authController.me)
router.post('/logout', authMiddleware, authController.logout)
router.post('/logout-all', authMiddleware, authController.logoutAllDevices)
router.post(
  '/change-password',
  authMiddleware,
  validate(ChangePasswordSchema),
  authController.changePassword,
)

module.exports = router
