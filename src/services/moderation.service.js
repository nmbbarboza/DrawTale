'use strict'

const ADULT_KEYWORDS = [
  'sexo',
  'sexual',
  'erotico',
  'erótico',
  'nudez',
  'porn',
  'violencia grafica',
  'violência gráfica',
  'gore',
]

function computeAgeRisk(text, ageRating = 'all') {
  const hay = String(text ?? '').toLowerCase()
  const hits = ADULT_KEYWORDS.filter((word) => hay.includes(word))
  const desired = String(ageRating ?? 'all').toLowerCase()
  const hasAdultWords = hits.length > 0
  const desiredAdult = desired === '18+'

  let riskLevel = 'none'
  if (hasAdultWords && !desiredAdult) riskLevel = 'high'
  else if (hasAdultWords || desiredAdult) riskLevel = 'medium'

  const confidence = riskLevel === 'high' ? 92 : riskLevel === 'medium' ? 70 : 25

  return {
    riskLevel,
    confidence,
    labels: hasAdultWords ? ['sexual_or_graphic_content'] : [],
    hits,
  }
}

module.exports = { computeAgeRisk }
