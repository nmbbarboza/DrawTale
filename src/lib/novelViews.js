'use strict'

const VIEW_DEDUP_MS = 24 * 60 * 60 * 1000

/**
 * @param {import('express').Request} req
 * @returns {string | null}
 */
function resolveViewerKey(req) {
  if (req.user?.id) return `u:${req.user.id}`
  const raw = req.headers['x-viewer-key']
  if (typeof raw === 'string' && raw.trim()) {
    return `a:${raw.trim().slice(0, 120)}`
  }
  return null
}

/**
 * Regista uma visualização (máx. 1 por viewer_key + novel nas últimas 24h).
 *
 * @param {import('@prisma/client').PrismaClient} prisma
 * @param {bigint} novelId
 * @param {{ userId?: number | null, viewerKey: string, skipIfAuthorId?: number | null }} opts
 */
async function recordNovelView(prisma, novelId, opts) {
  const { userId, viewerKey, skipIfAuthorId } = opts
  if (!viewerKey) return { recorded: false, reason: 'no_viewer_key' }
  if (skipIfAuthorId != null && userId != null && userId === skipIfAuthorId) {
    return { recorded: false, reason: 'author_self' }
  }

  const since = new Date(Date.now() - VIEW_DEDUP_MS)
  const recent = await prisma.novelView.findFirst({
    where: { novelId, viewerKey, createdAt: { gte: since } },
    select: { id: true },
  })
  if (recent) return { recorded: false, duplicate: true }

  await prisma.novelView.create({
    data: {
      novelId,
      userId: userId ?? null,
      viewerKey,
    },
  })
  return { recorded: true }
}

/**
 * @param {import('@prisma/client').PrismaClient} prisma
 * @param {bigint[]} novelIds
 * @returns {Promise<Map<string, number>>}
 */
async function getNovelViewCountMap(prisma, novelIds) {
  const views = new Map()
  if (!novelIds.length) return views
  const grouped = await prisma.novelView.groupBy({
    by: ['novelId'],
    where: { novelId: { in: novelIds } },
    _count: { _all: true },
  })
  for (const g of grouped) {
    views.set(g.novelId.toString(), Number(g._count?._all ?? 0))
  }
  return views
}

module.exports = {
  resolveViewerKey,
  recordNovelView,
  getNovelViewCountMap,
}
