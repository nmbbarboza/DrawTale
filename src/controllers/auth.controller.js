'use strict'

const crypto = require('node:crypto')
const bcrypt = require('bcryptjs')
const jwt = require('jsonwebtoken')
const { getPrisma } = require('../lib/prisma')
const { asyncHandler } = require('../utils/asyncHandler')
const { ApiResponse } = require('../utils/ApiResponse')
const emailService = require('../services/email.service')

const BCRYPT_ROUNDS = 10
const MIN_PASSWORD_LENGTH = 8
const USERNAME_MIN = 3
const USERNAME_MAX = 50

const ACCESS_EXPIRES =
  process.env.JWT_ACCESS_EXPIRES_IN ||
  process.env.JWT_ACCESS_EXPIRES ||
  process.env.JWT_EXPIRES_IN ||
  '15m'
const REFRESH_EXPIRES =
  process.env.JWT_REFRESH_EXPIRES_IN ||
  process.env.JWT_REFRESH_EXPIRES ||
  '30d'

function httpError(message, statusCode) {
  const err = new Error(message)
  err.statusCode = statusCode
  return err
}

function getAccessSecret() {
  const secret = process.env.JWT_SECRET
  if (!secret) {
    throw httpError('JWT_SECRET is not configured', 500)
  }
  return secret
}

function getRefreshSecret() {
  const secret =
    process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET
  if (!secret) {
    throw httpError('JWT_REFRESH_SECRET or JWT_SECRET is not configured', 500)
  }
  return secret
}

function signAccessToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      username: user.username,
      tokenUse: 'access',
    },
    getAccessSecret(),
    { expiresIn: ACCESS_EXPIRES },
  )
}

function signRefreshToken(userId) {
  return jwt.sign(
    { sub: userId, tokenUse: 'refresh' },
    getRefreshSecret(),
    { expiresIn: REFRESH_EXPIRES },
  )
}

function userPublic(user) {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    roleId: user.roleId,
    isVerified: user.isVerified,
    createdAt: user.createdAt,
  }
}

function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

function normalizeUsername(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function generateVerificationCode() {
  return String(crypto.randomInt(100000, 1000000))
}

const register = asyncHandler(async (req, res) => {
  const username = normalizeUsername(req.body?.username)
  const email = normalizeEmail(req.body?.email)
  const password = req.body?.password

  if (username.length < USERNAME_MIN || username.length > USERNAME_MAX) {
    throw httpError(
      `Username must be between ${USERNAME_MIN} and ${USERNAME_MAX} characters`,
      400,
    )
  }
  if (!email) {
    throw httpError('Email is required', 400)
  }
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    throw httpError(
      `Password must be at least ${MIN_PASSWORD_LENGTH} characters`,
      400,
    )
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS)
  const verificationCode = generateVerificationCode()
  const verificationExpires = new Date(Date.now() + 15 * 60 * 1000)

  let createdId = null
  try {
    const created = await getPrisma().user.create({
      data: {
        username,
        email,
        passwordHash,
        verificationCode,
        verificationExpires,
      },
    })
    createdId = created.id
  } catch (e) {
    if (e.code === 'P2002') {
      throw httpError('Username or email already registered', 409)
    }
    throw e
  }

  try {
    await emailService.sendVerificationEmail(email, username, verificationCode)
  } catch (e) {
    console.error('[auth] sendVerificationEmail failed', e)
    if (createdId != null) {
      await getPrisma().user.delete({ where: { id: createdId } }).catch(() => {})
    }
    throw httpError(
      e.message || 'Could not send verification email',
      e.statusCode || 502,
    )
  }

  res.status(201).json(
    ApiResponse.success({
      message: 'Check your email for the verification code',
    }),
  )
})

const verifyEmail = asyncHandler(async (req, res) => {
  const email = normalizeEmail(req.body?.email)
  const rawCode = req.body?.code
  const code =
    typeof rawCode === 'string'
      ? rawCode.replace(/\s/g, '').trim()
      : String(rawCode ?? '')

  if (!email || code.length !== 6 || !/^\d{6}$/.test(code)) {
    throw httpError('Invalid email or code', 400)
  }

  const user = await getPrisma().user.findUnique({ where: { email } })
  if (!user) {
    throw httpError('Invalid email or code', 400)
  }
  if (user.isVerified) {
    throw httpError('Email already verified', 400)
  }
  if (!user.verificationCode || user.verificationCode !== code) {
    throw httpError('Invalid or expired code', 400)
  }
  if (!user.verificationExpires || user.verificationExpires <= new Date()) {
    throw httpError('Invalid or expired code', 400)
  }

  await getPrisma().user.update({
    where: { id: user.id },
    data: {
      isVerified: true,
      verificationCode: null,
      verificationExpires: null,
    },
  })

  const fresh = await getPrisma().user.findUnique({ where: { id: user.id } })
  if (!fresh) {
    throw httpError('User not found', 500)
  }

  const accessToken = signAccessToken(fresh)
  const refreshToken = signRefreshToken(fresh.id)

  res.json(
    ApiResponse.success({
      accessToken,
      refreshToken,
      user: userPublic(fresh),
    }),
  )
})

const resendCode = asyncHandler(async (req, res) => {
  const email = normalizeEmail(req.body?.email)
  if (!email) {
    throw httpError('Email is required', 400)
  }

  const user = await getPrisma().user.findUnique({ where: { email } })
  if (!user) {
    throw httpError('User not found', 404)
  }
  if (user.isVerified) {
    throw httpError('Email already verified', 400)
  }

  const verificationCode = generateVerificationCode()
  const verificationExpires = new Date(Date.now() + 15 * 60 * 1000)

  await getPrisma().user.update({
    where: { id: user.id },
    data: { verificationCode, verificationExpires },
  })

  try {
    await emailService.sendVerificationEmail(email, user.username, verificationCode)
  } catch (e) {
    console.error('[auth] resend sendVerificationEmail failed', e)
    throw httpError(
      e.message || 'Could not send verification email',
      e.statusCode || 502,
    )
  }

  res.json(ApiResponse.success({ message: 'New code sent' }))
})

const login = asyncHandler(async (req, res) => {
  const email = normalizeEmail(req.body?.email)
  const password = req.body?.password

  if (!email || typeof password !== 'string') {
    throw httpError('Invalid email or password', 401)
  }

  const user = await getPrisma().user.findUnique({ where: { email } })
  if (!user) {
    throw httpError('Invalid email or password', 401)
  }

  const ok = await bcrypt.compare(password, user.passwordHash)
  if (!ok) {
    throw httpError('Invalid email or password', 401)
  }

  if (user.isVerified === false) {
    throw httpError('Please verify your email before logging in', 403)
  }

  const accessToken = signAccessToken(user)
  const refreshToken = signRefreshToken(user.id)

  res.json(
    ApiResponse.success({
      accessToken,
      refreshToken,
      user: userPublic(user),
    }),
  )
})

const me = asyncHandler(async (req, res) => {
  const u = req.user
  if (!u?.id) {
    throw httpError('Unauthorized', 401)
  }
  res.json(
    ApiResponse.success({
      id: String(u.id),
      username: u.username,
      email: u.email,
      roleId: u.role?.id ?? null,
      role: u.role ?? null,
      roleName: u.roleName ?? u.role?.name ?? 'reader',
      isVerified: u.isVerified,
      originalityScore: u.originalityScore,
    }),
  )
})

const refreshToken = asyncHandler(async (req, res) => {
  const token =
    typeof req.body?.refreshToken === 'string'
      ? req.body.refreshToken.trim()
      : ''

  if (!token) {
    throw httpError('Refresh token is required', 400)
  }

  let payload
  try {
    payload = jwt.verify(token, getRefreshSecret())
  } catch {
    throw httpError('Invalid or expired refresh token', 401)
  }

  if (payload.tokenUse !== 'refresh') {
    throw httpError('Invalid refresh token', 401)
  }

  const userId =
    typeof payload.sub === 'number' ? payload.sub : parseInt(payload.sub, 10)
  if (Number.isNaN(userId)) {
    throw httpError('Invalid refresh token', 401)
  }

  const user = await getPrisma().user.findUnique({ where: { id: userId } })
  if (!user) {
    throw httpError('Invalid refresh token', 401)
  }

  if (user.isVerified === false) {
    throw httpError('Please verify your email before logging in', 403)
  }

  const accessToken = signAccessToken(user)

  res.json(ApiResponse.success({ accessToken }))
})

module.exports = {
  register,
  verifyEmail,
  resendCode,
  login,
  me,
  refreshToken,
}
