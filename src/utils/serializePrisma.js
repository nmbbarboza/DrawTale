'use strict'

function serializeVisualNovel(row) {
  if (!row) return null
  let tags = null
  if (typeof row.tagsJson === 'string' && row.tagsJson.trim()) {
    try {
      const parsed = JSON.parse(row.tagsJson)
      tags = Array.isArray(parsed) ? parsed : null
    } catch {
      tags = null
    }
  }
  return {
    id: row.id.toString(),
    title: row.title,
    description: row.description,
    coverImageUrl: row.coverImageUrl,
    authorId: row.authorId,
    orientation: row.orientation,
    status: row.status,
    genre: row.genre ?? null,
    featured: Boolean(row.featured),
    featuredOrder: row.featuredOrder ?? null,
    localProjectId: row.localProjectId ?? null,
    tags,
    ageRating: row.ageRating ?? null,
    language: row.language ?? null,
    visibility: row.visibility ?? null,
    readingStructure: row.readingStructure ?? 'continuous',
    isAdult: row.isAdult,
    forkedFromId:
      row.forkedFromId != null ? row.forkedFromId.toString() : null,
    originalityScore: row.originalityScore,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

function serializeScene(row) {
  if (!row) return null
  return {
    id: row.id.toString(),
    vnId: row.vnId != null ? row.vnId.toString() : null,
    sceneCode: row.sceneCode,
    title: row.title,
    description: row.description,
    type: row.sceneType,
    orientation: row.orientation,
    width: row.width,
    height: row.height,
    orderNumber: row.orderNumber,
    backgroundAssetId:
      row.backgroundAssetId != null
        ? row.backgroundAssetId.toString()
        : null,
    musicAssetId:
      row.musicAssetId != null ? row.musicAssetId.toString() : null,
    textContent: row.textContent,
    createdAt: row.createdAt,
  }
}

function serializeCharacter(row) {
  if (!row) return null
  return {
    id: row.id.toString(),
    vnId: row.vnId != null ? row.vnId.toString() : null,
    name: row.name,
    description: row.description,
    color: row.color,
    defaultSpriteId:
      row.defaultSpriteId != null ? row.defaultSpriteId.toString() : null,
    createdAt: row.createdAt,
  }
}

function serializeVariable(row) {
  if (!row) return null
  return {
    id: row.id.toString(),
    vnId: row.vnId != null ? row.vnId.toString() : null,
    name: row.name,
    type: row.type,
    defaultValue: row.defaultValue,
    description: row.description,
  }
}

function serializeCommunityPost(row) {
  if (!row) return null
  return {
    id: row.id.toString(),
    authorId: row.authorId,
    novelId: row.novelId != null ? row.novelId.toString() : null,
    title: row.title,
    excerpt: row.excerpt,
    coverImageUrl: row.coverImageUrl,
    postType: row.postType,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    author: row.author
      ? {
          id: row.author.id,
          username: row.author.username,
          avatarUrl: row.author.avatarUrl ?? null,
        }
      : null,
  }
}

module.exports = {
  serializeVisualNovel,
  serializeScene,
  serializeCharacter,
  serializeVariable,
  serializeCommunityPost,
}
