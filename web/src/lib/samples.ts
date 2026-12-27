const general = [
  'O que este projeto faz?',
  'Quais foram as maiores mudanças?',
  'Como o projeto era no começo?',
]

const samples: Record<string, string[]> = {
  'georgepxto/portfolio': [
    'Quando mudou para Astro?',
    'Por que a página travava?',
    'Quando entrou a versão em inglês?',
  ],
  'georgepxto/wireless-battery-rust': [
    'Por que o Bluetooth parou de usar a busca do Windows?',
    'Por que a licença mudou para GPL-3.0?',
    'Como o projeto evoluiu?',
  ],
}

export const samplesFor = (owner: string, name: string) =>
  samples[`${owner}/${name}`.toLowerCase()] ?? general
