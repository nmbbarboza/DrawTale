'use strict'

const crypto = require('node:crypto')
const bcrypt = require('bcryptjs')
const { getPrisma } = require('../lib/prisma')
const { asyncHandler } = require('../utils/asyncHandler')
const { ApiResponse } = require('../utils/ApiResponse')
const { issueTokenPair, clearUserRefreshTokens } = require('../lib/authTokens')
const {
  verifyRefreshToken,
  generateAccessToken,
  generateRefreshToken,
} = require('../lib/tokens')
const {
  revokeToken,
  revokeAllUserTokens,
} = require('../lib/tokenRevocation')

const BCRYPT_ROUNDS = 12
const ACTIVATION_TTL_MS = 2 * 60 * 60 * 1000
const DESKTOP_CHALLENGE_TTL_MS = 15 * 60 * 1000

function httpError(message, statusCode) {
  const err = new Error(message)
  err.statusCode = statusCode
  return err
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
  const prisma = getPrisma()
  const fullUser = user.role
    ? user
    : await prisma.user.findUnique({
        where: { id: user.id },
        include: { role: true },
      })

  const { accessToken, refreshToken } = await issueTokenPair(fullUser)

  if (isStudioClient && deviceId) {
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
      user: userPublic(fullUser),
    }),
  )
}

const register = asyncHandler(async (req, res) => {
  const body = req.validated ?? req.body ?? {}
  const username = normalizeUsername(body.username)
  const email = normalizeEmail(body.email)
  const password = body.password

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
  const body = req.validated ?? req.body ?? {}
  const email = normalizeEmail(body.email)
  const rawCode = body.code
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

  const fresh = await prisma.user.findUnique({
    where: { id: user.id },
    include: { role: true },
  })
  if (!fresh) {
    throw httpError('User not found', 500)
  }

  const { accessToken, refreshToken } = await issueTokenPair(fresh)

  res.json(
    ApiResponse.success({
      accessToken,
      refreshToken,
      user: userPublic(fresh),
    }),
  )
})

const resendCode = asyncHandler(async (req, res) => {
  const body = req.validated ?? req.body ?? {}
  const email = normalizeEmail(body.email)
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
  const body = req.validated ?? req.body ?? {}
  const email = normalizeEmail(body.email)
  const password = body.password

  const prisma = getPrisma()
  const user = await prisma.user.findUnique({ where: { email } })
  if (!user) {
    throw httpError('Invalid email or password', 401)
  }

  if (user.isBanned) {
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
  const deviceId = normalizeDeviceId(body.deviceId)
  const isStudioClient = client === 'studio' || client === 'electron'

  if (isStudioClient && !deviceId) {
    throw httpError(
      'Drawtale Studio deve enviar deviceId no pedido de login.',
      400,
    )
  }

  const needsDesktopApproval =
    isStudioClient && user.mobileActivatedAt != null && deviceId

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
    const user = await prisma.user.findUnique({
      where: { id: row.userId },
      include: { role: true },
    })
    if (!user) {
      throw httpError('User not found', 500)
    }

    if (row.refreshToken) {
      try {
        const payload = verifyRefreshToken(row.refreshToken)
        await prisma.refreshToken.upsert({
          where: { jti: payload.jti },
          create: {
            jti: payload.jti,
            userId: user.id,
            expiresAt: new Date(payload.exp * 1000),
          },
          update: {
            expiresAt: new Date(payload.exp * 1000),
          },
        })
      } catch {
        /* legacy token without jti */
      }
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
  const body = req.validated ?? req.body ?? {}
  const rawCode = body.approvalCode ?? body.code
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

  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { role: true },
  })
  if (!user || !user.isVerified) {
    throw httpError('Unauthorized', 401)
  }

  const { accessToken, refreshToken } = await issueTokenPair(user)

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

const refreshTokenHandler = asyncHandler(async (req, res) => {
  const body = req.validated ?? req.body ?? {}
  const token =
    typeof body.refreshToken === 'string' ? body.refreshToken.trim() : ''

  if (!token) {
    throw httpError('Missing refresh token', 400)
  }

  let payload
  try {
    payload = verifyRefreshToken(token)
  } catch {
    throw httpError('Invalid refresh token', 401)
  }

  if (payload.tokenUse != null && payload.tokenUse !== 'refresh') {
    throw httpError('Invalid refresh token', 401)
  }

  const prisma = getPrisma()
  const userId = parseInt(String(payload.sub), 10)
  if (Number.isNaN(userId)) {
    throw httpError('Invalid refresh token', 401)
  }

  let stored = null
  let refreshTableReady = true
  try {
    stored = await prisma.refreshToken.findUnique({
      where: { jti: payload.jti },
      include: { user: { include: { role: true } } },
    })
  } catch {
    refreshTableReady = false
  }

  if (refreshTableReady && payload.jti && !stored) {
    await revokeAllUserTokens(userId)
    throw httpError('Token reuse detected', 401)
  }

  if (stored) {
    if (stored.expiresAt < new Date() || stored.user.isBanned) {
      await prisma.refreshToken.delete({ where: { jti: payload.jti } }).catch(() => {})
      throw httpError('Refresh token expired', 401)
    }

    await prisma.refreshToken.delete({ where: { jti: payload.jti } })

    const newAccess = generateAccessToken(stored.user)
    const newRefresh = generateRefreshToken(stored.user)
    const newPayload = verifyRefreshToken(newRefresh)

    await prisma.refreshToken.create({
      data: {
        jti: newPayload.jti,
        userId: stored.user.id,
        expiresAt: new Date(newPayload.exp * 1000),
      },
    })

    return res.json(
      ApiResponse.success({
        accessToken: newAccess,
        refreshToken: newRefresh,
      }),
    )
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { role: true },
  })
  if (!user || user.isBanned || !user.isVerified) {
    throw httpError('Invalid refresh token', 401)
  }

  const accessToken = generateAccessToken(user)
  const newRefresh = generateRefreshToken(user)
  const newPayload = verifyRefreshToken(newRefresh)

  try {
    await prisma.refreshToken.create({
      data: {
        jti: newPayload.jti,
        userId: user.id,
        expiresAt: new Date(newPayload.exp * 1000),
      },
    })
  } catch {
    /* legacy migration */
  }

  res.json(
    ApiResponse.success({
      accessToken,
      refreshToken: newRefresh,
    }),
  )
})

const logout = asyncHandler(async (req, res) => {
  const jti = req.token?.jti
  const expiresAt = req.token?.exp

  if (jti && expiresAt) {
    await revokeToken(jti, expiresAt)
  }

  await clearUserRefreshTokens(req.user.id)

  res.json(ApiResponse.success({ ok: true }))
})

const logoutAllDevices = asyncHandler(async (req, res) => {
  const prisma = getPrisma()

  await clearUserRefreshTokens(req.user.id)
  await revokeAllUserTokens(req.user.id)

  await prisma.user.update({
    where: { id: req.user.id },
    data: { passwordChangedAt: new Date() },
  })

  res.json(ApiResponse.success({ ok: true }))
})

const changePassword = asyncHandler(async (req, res) => {
  const body = req.validated ?? req.body ?? {}
  const prisma = getPrisma()

  const user = await prisma.user.findUnique({
    where: { id: req.user.id },
    select: { passwordHash: true },
  })

  const valid = await bcrypt.compare(
    body.currentPassword,
    user.passwordHash,
  )
  if (!valid) {
    throw httpError('Password actual incorrecta', 401)
  }

  const newHash = await bcrypt.hash(body.newPassword, BCRYPT_ROUNDS)

  await prisma.user.update({
    where: { id: req.user.id },
    data: {
      passwordHash: newHash,
      passwordChangedAt: new Date(),
    },
  })

  await revokeAllUserTokens(req.user.id)
  await clearUserRefreshTokens(req.user.id)

  res.json(ApiResponse.success({ ok: true }))
})

module.exports = {
  register,
  verifyEmail,
  resendCode,
  login,
  getLoginChallengeStatus,
  approveDesktopLogin,
  me,
  refreshToken: refreshTokenHandler,
  logout,
  logoutAllDevices,
  changePassword,
}
