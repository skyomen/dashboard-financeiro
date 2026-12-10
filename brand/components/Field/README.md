# Field

Campo de texto de vidro com rótulo sempre visível acima e uma linha de apoio abaixo.

- Rótulo no estilo `rotulo`, em cima do campo, nunca só como texto de exemplo.
- Campo com 52 px de altura, `radius-lg`, receita de vidro com borda `glass-border-control`.
- Foco: borda e anel em menta (`menta-400`), para o campo ativo ficar claro sobre o vidro.
- Erro: borda e mensagem em salmão (`negative` do tema escuro), com a mensagem dizendo o que fazer ("A senha precisa ter 8 caracteres ou mais"), não só que deu errado. Marque `aria-invalid="true"`.
- A linha de apoio usa `corpo-sm` em creme a 80%.

Quem usa fornece rótulo, tipo do campo e mensagens.
