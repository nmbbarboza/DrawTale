'use strict'

const { z } = require('zod')

const RegisterSchema = z.object({
  username: z.string().min(3).max(50).trim(),
  email: z.string().email().max(100),
  password: z.string().min(8).max(128),
  deviceId: z.string().max(128).optional(),
  clientType: z.string().max(30).optional(),
})

const LoginSchema = z.object({
  email: z.string().email().max(100),
  password: z.string().min(1).max(128),
  deviceId: z.string().max(128).optional(),
  clientType: z.string().max(30).optional(),
})

const VerifyEmailSchema = z.object({
  email: z.string().email().max(100),
  code: z.union([z.string(), z.number()]),
})

const ResendCodeSchema = z.object({
  email: z.string().email().max(100),
})

const RefreshTokenSchema = z.object({
  refreshToken: z.string().min(1),
})

const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128),
})

const ApproveDesktopLoginSchema = z.object({
  approvalCode: z.union([z.string(), z.number()]).optional(),
  code: z.union([z.string(), z.number()]).optional(),
})

module.exports = {
  RegisterSchema,
  LoginSchema,
  VerifyEmailSchema,
  ResendCodeSchema,
  RefreshTokenSchema,
  ChangePasswordSchema,
  ApproveDesktopLoginSchema,
}
