'use strict'

const crypto = require('node:crypto')
const bcrypt = require('bcryptjs')
const jwt = require('jsonwebtoken')
const { getPrisma } = require('../lib/prisma')
const { asyncHandler } = require('../utils/asyncHandler')
const { ApiResponse } = require('../utils/ApiResponse')

const BCRYPT_ROUNDS = 10
const MIN_PASSWORD_LENGTH = 8
const USERNAME_MIN = 3
const USERNAME_MAX = 50

const ACTIVATION_TTL_MS = 2 * 60 * 60 * 1000
const DESKTOP_CHALLENGE_TTL_MS = 15 * 60 * 1000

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

function getDrawtaleClient(req) {
  const h = req.headers['x-drawtale-client']
  if (typeof h === 'string' && h.trim()) return h.trim().toLowerCase()
  const b = req.body?.clientType
  if (typeof b === 'string') return b.trim().toLowerCase()
  return ''
}

function hashDesktopApprovalCode(code) {
  const pepper =
    process.env.APPROVAL_CODE_PEPPER ||
    process.env.JWT_SECRET ||
    'drawtale-dev-pepper'
  return crypto.createHmac('sha256', pepper).update(code).digest('hex')
}

function normalizeDeviceId(raw) {
  if (typeof raw !== 'string') return ''
  return raw.trim().slice(0, 128)
}

async function issueTokensAndMaybeTrustDevice(
  res,
  user,
  { deviceId, isStudioClient },
) {
  const accessToken = signAccessToken(user)
  const refreshToken = signRefreshToken(user.id)

  if (isStudioClient && deviceId) {
    const prisma = getPrisma()
    await prisma.trustedDevice.upsert({
      where: {
        userId_deviceId: { userId: user.id, deviceId },
      },
      create: { userId: user.id, deviceId },
      update: {},
    })
  }

  res.json(
    ApiResponse.success({
      accessToken,
      refreshToken,
      user: userPublic(user),
    }),
  )
}

/** Registo: código mostrado no Studio; ativação na app (ou no ecrã verify). Sem email. */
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
  const verificationExpires = new Date(Date.now() + ACTIVATION_TTL_MS)

  try {
    await getPrisma().user.create({
      data: {
        username,
        email,
        passwordHash,
        verificationCode,
        verificationExpires,
      },
    })
  } catch (e) {
    if (e.code === 'P2002') {
      throw httpError('Username or email already registered', 409)
    }
    throw e
  }

  res.status(201).json(
    ApiResponse.success({
      message:
        'Conta criada. Usa o código na app Drawtale (Configurações → Ativação) ou abaixo no Studio.',
      activationCode: verificationCode,
      expiresAt: verificationExpires.toISOString(),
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

  const prisma = getPrisma()
  const user = await prisma.user.findUnique({ where: { email } })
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

  const client = getDrawtaleClient(req)
  const updateData = {
    isVerified: true,
    verificationCode: null,
    verificationExpires: null,
  }
  if (client === 'android') {
    updateData.mobileActivatedAt = user.mobileActivatedAt ?? new Date()
  }

  await prisma.user.update({
    where: { id: user.id },
    data: updateData,
  })

  const fresh = await prisma.user.findUnique({ where: { id: user.id } })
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

/** Novo código de ativação (sem email); devolvido na resposta JSON. */
const resendCode = asyncHandler(async (req, res) => {
  const email = normalizeEmail(req.body?.email)
  if (!email) {
    throw httpError('Email is required', 400)
  }

  const prisma = getPrisma()
  const user = await prisma.user.findUnique({ where: { email } })
  if (!user) {
    throw httpError('User not found', 404)
  }
  if (user.isVerified) {
    throw httpError('Email already verified', 400)
  }

  const verificationCode = generateVerificationCode()
  const verificationExpires = new Date(Date.now() + ACTIVATION_TTL_MS)

  await prisma.user.update({
    where: { id: user.id },
    data: { verificationCode, verificationExpires },
  })

  res.json(
    ApiResponse.success({
      message: 'Novo código gerado.',
      activationCode: verificationCode,
      expiresAt: verificationExpires.toISOString(),
    }),
  )
})

const login = asyncHandler(async (req, res) => {
  const email = normalizeEmail(req.body?.email)
  const password = req.body?.password

  if (!email || typeof password !== 'string') {
    throw httpError('Invalid email or password', 401)
  }

  const prisma = getPrisma()
  const user = await prisma.user.findUnique({ where: { email } })
  if (!user) {
    throw httpError('Invalid email or password', 401)
  }

  const ok = await bcrypt.compare(password, user.passwordHash)
  if (!ok) {
    throw httpError('Invalid email or password', 401)
  }

  if (user.isVerified === false) {
    throw httpError(
      'Ativa a conta com o código de 6 dígitos na app Drawtale ou no ecrã de verificação do Studio.',
      403,
    )
  }

  const client = getDrawtaleClient(req)
  const deviceId = normalizeDeviceId(req.body?.deviceId)
  const isStudioClient = client === 'studio' || client === 'electron'

  if (isStudioClient && !deviceId) {
    throw httpError(
      'Drawtale Studio deve enviar deviceId no pedido de login.',
      400,
    )
  }

  const needsDesktopApproval =
    isStudioClient &&
    user.mobileActivatedAt != null &&
    deviceId

  if (needsDesktopApproval) {
    const trusted = await prisma.trustedDevice.findUnique({
      where: {
        userId_deviceId: { userId: user.id, deviceId },
      },
    })
    if (!trusted) {
      await prisma.desktopLoginChallenge.deleteMany({
        where: { userId: user.id, usedAt: null },
      })

      const approvalCode = generateVerificationCode()
      const publicId = crypto.randomUUID()
      const codeHash = hashDesktopApprovalCode(approvalCode)
      const expiresAt = new Date(Date.now() + DESKTOP_CHALLENGE_TTL_MS)

      await prisma.desktopLoginChallenge.create({
        data: {
          publicId,
          userId: user.id,
          deviceId,
          codeHash,
          expiresAt,
        },
      })

      return res.json(
        ApiResponse.success({
          needsDeviceApproval: true,
          challengePublicId: publicId,
          approvalCode,
          expiresAt: expiresAt.toISOString(),
        }),
      )
    }
  }

  await issueTokensAndMaybeTrustDevice(res, user, {
    deviceId,
    isStudioClient,
  })
})

const getLoginChallengeStatus = asyncHandler(async (req, res) => {
  const publicId =
    typeof req.params?.publicId === 'string' ? req.params.publicId.trim() : ''
  if (!publicId || publicId.length > 40) {
    throw httpError('Invalid challenge', 400)
  }

  const prisma = getPrisma()
  const row = await prisma.desktopLoginChallenge.findUnique({
    where: { publicId },
  })

  if (!row) {
    throw httpError('Challenge not found', 404)
  }

  const now = new Date()

  if (row.accessToken) {
    const user = await prisma.user.findUnique({ where: { id: row.userId } })
    if (!user) {
      throw httpError('User not found', 500)
    }
    const payload = {
      status: 'complete',
      accessToken: row.accessToken,
      refreshToken: row.refreshToken,
      user: userPublic(user),
    }
    await prisma.desktopLoginChallenge.update({
      where: { id: row.id },
      data: { accessToken: null, refreshToken: null },
    })
    return res.json(ApiResponse.success(payload))
  }

  if (row.usedAt) {
    return res.json(ApiResponse.success({ status: 'consumed' }))
  }

  if (row.expiresAt <= now) {
    return res.json(ApiResponse.success({ status: 'expired' }))
  }

  return res.json(ApiResponse.success({ status: 'pending' }))
})

const approveDesktopLogin = asyncHandler(async (req, res) => {
  const rawCode = req.body?.approvalCode ?? req.body?.code
  const code =
    typeof rawCode === 'string'
      ? rawCode.replace(/\s/g, '').trim()
      : String(rawCode ?? '')

  if (!code || code.length !== 6 || !/^\d{6}$/.test(code)) {
    throw httpError('Código inválido', 400)
  }

  const prisma = getPrisma()
  const userId = req.user.id
  const now = new Date()

  const pending = await prisma.desktopLoginChallenge.findMany({
    where: {
      userId,
      usedAt: null,
      expiresAt: { gt: now },
    },
    orderBy: { createdAt: 'desc' },
  })

  const codeHash = hashDesktopApprovalCode(code)
  const challenge = pending.find((c) => c.codeHash === codeHash)
  if (!challenge) {
    throw httpError('Código incorreto ou já utilizado', 400)
  }

  const user = await prisma.user.findUnique({ where: { id: userId } })
  if (!user || !user.isVerified) {
    throw httpError('Unauthorized', 401)
  }

  const accessToken = signAccessToken(user)
  const refreshToken = signRefreshToken(user.id)

  await prisma.trustedDevice.upsert({
    where: {
      userId_deviceId: {
        userId: user.id,
        deviceId: challenge.deviceId,
      },
    },
    create: { userId: user.id, deviceId: challenge.deviceId },
    update: {},
  })

  await prisma.desktopLoginChallenge.update({
    where: { id: challenge.id },
    data: {
      usedAt: new Date(),
      accessToken,
      refreshToken,
    },
  })

  res.json(ApiResponse.success({ ok: true }))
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
  getLoginChallengeStatus,
  approveDesktopLogin,
  me,
  refreshToken,
}
