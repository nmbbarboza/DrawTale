'use strict'

function serializeVisualNovel(row) {
  if (!row) return null
  return {
    id: row.id.toString(),
    title: row.title,
    description: row.description,
    coverImageUrl: row.coverImageUrl,
    authorId: row.authorId,
    orientation: row.orientation,
    status: row.status,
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

module.exports = {
  serializeVisualNovel,
  serializeScene,
  serializeCharacter,
  serializeVariable,
}
