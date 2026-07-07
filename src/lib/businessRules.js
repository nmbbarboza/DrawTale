'use strict'

const LIMITS = {
  MAX_SCENES_PER_NOVEL: 200,
  MAX_LAYERS_PER_SCENE: 50,
  MAX_NOVELS_FREE_USER: 10,
  MAX_NOVELS_PREMIUM_USER: 999,
  MAX_TAG_COUNT: 10,
  MAX_COMMENT_LENGTH: 2000,
  MAX_BIO_LENGTH: 500,
  MAX_TITLE_LENGTH: 200,
  MAX_SYNOPSIS_LENGTH: 2000,
  MAX_ASSET_SIZE_BYTES: 20 * 1024 * 1024,
  ALLOWED_IMAGE_TYPES: ['image/jpeg', 'image/png', 'image/webp'],
}

const PROTECTED_FIELDS = [
  'id',
  'authorId',
  'userId',
  'createdAt',
  'updatedAt',
  'isAdmin',
  'isPremium',
  'isVerified',
  'status',
  'publishedAt',
  'viewCount',
  'likeCount',
  'storageBytes',
  'role',
  'roleId',
  'passwordHash',
  'emailVerifiedAt',
  'stripeCustomerId',
  'featured',
  'featuredOrder',
  'originalityScore',
  'forkedFromId',
]

/**
 * @param {Record<string, unknown>} obj
 * @returns {Record<string, unknown>}
 */
function stripProtected(obj) {
  const out = { ...obj }
  for (const f of PROTECTED_FIELDS) {
    delete out[f]
  }
  return out
}

/**
 * Publicação imediata (`published`) vs fila de moderação (`pending_review`).
 * - `AUTO_APPROVE_PUBLISH=true` — qualquer ambiente (ex.: Azure `vn-backend`).
 * - `DEV_AUTO_APPROVE_PUBLISH` — legado; em `development` default é auto-aprovar se não for `false`.
 */
function resolveAutoApprovePublish() {
  const explicit =
    process.env.AUTO_APPROVE_PUBLISH ?? process.env.DEV_AUTO_APPROVE_PUBLISH
  if (explicit === 'true' || explicit === '1') return true
  if (explicit === 'false' || explicit === '0') return false
  return process.env.NODE_ENV === 'development'
}

module.exports = {
  LIMITS,
  PROTECTED_FIELDS,
  stripProtected,
  resolveAutoApprovePublish,
}
