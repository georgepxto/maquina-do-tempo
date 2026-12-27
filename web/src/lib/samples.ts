const samples: Record<string, string[]> = {
  'georgepxto/wireless-battery-rust': [
    'Por que o Bluetooth parou de usar a busca do Windows?',
    'Por que a licença mudou para GPL-3.0?',
    'O que mudou na leitura durante jogos?',
  ],
}

export const samplesFor = (owner: string, name: string) =>
  samples[`${owner}/${name}`.toLowerCase()] ?? []
