'use strict'

function scoreNovelForSuggestions(item, ctx) {
  const likes = Number(item?._count?.likes ?? 0)
  const comments = Number(item?._count?.comments ?? 0)
  const views = Number(item?._count?.views ?? 0)
  const avgRating = Number(item?.avgRating ?? 0)
  const recencyHours = Math.max(
    1,
    (Date.now() - new Date(item.updatedAt).getTime()) / 3600000,
  )
  const recencyBoost = Math.max(0.15, 1 / Math.sqrt(recencyHours))
  const followsBoost = ctx?.followedAuthorIds?.has?.(item?.author?.id) ? 1.35 : 1
  const tagAffinity =
    item?.genre && ctx?.genres?.has?.(String(item.genre).toLowerCase()) ? 1.2 : 1
  return (likes * 2 + comments * 1.25 + views * 0.05 + avgRating * 8) * recencyBoost * followsBoost * tagAffinity
}

function diversifyByAuthor(sortedItems, maxPerAuthor = 2) {
  const out = []
  const authorCount = new Map()
  for (const item of sortedItems) {
    const authorId = item?.author?.id ?? 0
    const used = authorCount.get(authorId) ?? 0
    if (used >= maxPerAuthor) continue
    authorCount.set(authorId, used + 1)
    out.push(item)
  }
  return out
}

module.exports = {
  scoreNovelForSuggestions,
  diversifyByAuthor,
}
