// O site de portfólio não tem API nem IA: mostra o histórico e as respostas já gravadas.
export const recorded = import.meta.env.MODE === 'vitrine'

// Só no seu computador: em desenvolvimento ou na versão que o iniciar.bat abre.
// Pelo celular, na mesma rede, a tela só consulta e pergunta.
export const canImport =
  (import.meta.env.DEV || import.meta.env.MODE === 'pc') && ['127.0.0.1', 'localhost'].includes(location.hostname)
