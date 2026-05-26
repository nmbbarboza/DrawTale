'use strict'

function normalizeAgeRating(rawAgeRating) {
  const value = String(rawAgeRating ?? 'all').trim().toLowerCase()
  if (value === '18+' || value === '16+' || value === '12+' || value === 'all') {
    return value
  }
  return 'all'
}

function buildCreatorSupportReport(input) {
  const title = String(input?.title ?? '').trim()
  const description = String(input?.description ?? '').trim()
  const tags = Array.isArray(input?.tags) ? input.tags : []
  const scenesCount = Math.max(0, Number(input?.scenesCount ?? 0))
  const ageRating = normalizeAgeRating(input?.ageRating)

  const checks = [
    { id: 'title_present', ok: title.length >= 3, hint: 'Define um título mais descritivo (>= 3 caracteres).' },
    { id: 'description_present', ok: description.length >= 40, hint: 'Adiciona uma descrição com contexto (>= 40 caracteres).' },
    { id: 'tags_present', ok: tags.length >= 2, hint: 'Inclui pelo menos 2 tags para melhorar descoberta.' },
    { id: 'scenes_present', ok: scenesCount >= 1, hint: 'A obra precisa de pelo menos 1 cena para publicação.' },
    { id: 'age_rating_set', ok: ageRating !== 'all' || description.length >= 80, hint: 'Revê a classificação etária com base no conteúdo da obra.' },
  ]

  const passed = checks.filter((c) => c.ok).length
  const score = Math.round((passed / checks.length) * 100)
  const recommendations = checks.filter((c) => !c.ok).map((c) => c.hint)

  return {
    score,
    readiness: score >= 80 ? 'ready' : score >= 50 ? 'needs_attention' : 'not_ready',
    checks,
    recommendations,
  }
}

module.exports = {
  buildCreatorSupportReport,
  normalizeAgeRating,
}
