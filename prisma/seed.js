'use strict'

require('dotenv').config()

const { getPrisma } = require('../src/lib/prisma')

const COMMUNITIES = [
  {
    slug: 'fantasia',
    name: 'Fantasia',
    genre: 'fantasia',
    description: 'Mundos mágicos, elfos, dragões e aventuras épicas.',
  },
  {
    slug: 'romance',
    name: 'Romance',
    genre: 'romance',
    description: 'Histórias de amor, drama e emoção.',
  },
  {
    slug: 'terror',
    name: 'Terror',
    genre: 'terror',
    description: 'Horror, suspense e o desconhecido.',
  },
  {
    slug: 'aventura',
    name: 'Aventura',
    genre: 'aventura',
    description: 'Jornadas épicas e heróis improváveis.',
  },
  {
    slug: 'misterio',
    name: 'Mistério',
    genre: 'misterio',
    description: 'Enigmas, detetives e reviravoltas.',
  },
  {
    slug: 'ficcao',
    name: 'Ficção Científica',
    genre: 'ficcao',
    description: 'Tecnologia, espaço e futuros possíveis.',
  },
  {
    slug: 'slice-of-life',
    name: 'Slice of Life',
    genre: 'cotidiano',
    description: 'O dia-a-dia com charme e profundidade.',
  },
  {
    slug: 'acao',
    name: 'Ação',
    genre: 'acao',
    description: 'Combate, velocidade e adrenalina.',
  },
  {
    slug: 'geral',
    name: 'Geral',
    genre: 'geral',
    description: 'Para tudo o que não cabe numa categoria.',
  },
]

async function main() {
  const prisma = getPrisma()

  try {
    for (const c of COMMUNITIES) {
      await prisma.community.upsert({
        where: { slug: c.slug },
        create: { ...c, isPublic: true },
        update: {
          name: c.name,
          genre: c.genre,
          description: c.description,
        },
      })
    }

    console.log(`Seeded ${COMMUNITIES.length} genre communities`)
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
