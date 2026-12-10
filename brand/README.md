# settle.

Settle é um app de controle financeiro. O nome vem de *acertar as contas*, e a marca guarda essa ideia num detalhe só: o ponto final. Uma conta resolvida termina com ponto.

Este manual reúne tudo o que define a marca: logotipo, cores, tipografia, forma, voz e exemplos de uso. As cores, a tipografia, os espaçamentos e os raios estão em `tokens.json`; os arquivos de logo estão na seção Logotipo.

> **Proposta.** As regras de voz, o tamanho mínimo do logotipo e a direção de ícones abaixo são propostas minhas para aprovação. O logotipo, as cores e a tipografia foram os escolhidos durante a criação.

## Essência

- **Ideia central:** o ponto final. Resolver, fechar, deixar em dia.
- **Tom:** calmo, claro e direto. Dinheiro já é assunto tenso; a marca não precisa ser.
- **Frase de apoio (sugestão):** *Suas contas, resolvidas.* Precisa da sua aprovação antes de ir para produção.

## Voz e conteúdo

Proposta de princípios para os textos do app:

1. **Frases curtas e no presente.** Diga o que acontece agora.
2. **Palavras do dia a dia.** Escreva "conta" e "pagar", não "obrigação" e "liquidar".
3. **Sem culpa.** O app informa, não cobra nem julga.
4. **Números sempre claros.** Valor, data e situação na mesma linha.
5. **O ponto final é da marca.** Use "settle." só no logotipo. Em texto corrido, escreva Settle.

| Em vez de | Escreva |
| --- | --- |
| Você está inadimplente | Esta conta venceu em 5 de dezembro |
| Operação realizada com sucesso | Pagamento registrado |
| Ocorreu um erro inesperado | Não conseguimos salvar. Tente de novo |
| Saldo devedor | Falta pagar |

## Logotipo

O logotipo é a palavra **settle** em minúsculas, na fonte Sora SemiBold, seguida de um ponto redondo em menta. O símbolo é o **s.** da mesma fonte, com o mesmo ponto. As letras dos arquivos foram convertidas em curvas, então não dependem de a fonte estar instalada.

| Peça | Arquivo | Quando usar |
| --- | --- | --- |
| Logotipo | `settle-logotipo-petroleo.svg`, `settle-logotipo-creme.svg` | Cabeçalhos, documentos, cartão de visita, qualquer lugar com espaço |
| Símbolo | `settle-simbolo-petroleo.svg`, `settle-simbolo-creme.svg` | Espaços quadrados ou pequenos, avatar, favicon |
| Ícone do app | `settle-icone-app.svg` | Lojas de apps e tela inicial do celular |

**Versões de cor.** Petróleo (`petroleo-500`) com ponto `menta-600` sobre fundos claros. Creme com ponto `menta-400` sobre fundos escuros e sobre o degradê. O ponto é sempre menta, nunca de outra cor.

**Área de proteção.** Deixe livre, em todos os lados, o equivalente à altura do "s" minúsculo. Nada de texto, borda ou imagem dentro dessa área.

**Tamanho mínimo (proposta, a validar em aparelhos).** Logotipo com 72 px de largura; símbolo com 20 px de altura; ícone do app com 40 px de lado.

**Ícone do app.** Quadrado com cantos de 24% do lado (`radius-app-icon`), fundo no degradê da marca e o símbolo em creme com ponto menta, centralizado.

**Não faça**
- Não gire, estique, nem aplique sombra, contorno ou efeito no logotipo.
- Não troque a fonte nem escreva o logotipo em maiúsculas.
- Não mude a cor do ponto, nem use o ponto sem o resto.
- Não use o logotipo creme sobre fundo claro nem o petróleo sobre fundo escuro.
- Não coloque o logotipo sobre fotos que reduzam o contraste.

## Cores

O petróleo é a cor da marca; a menta existe para o ponto e para pequenos destaques. O creme e o papel dão calor ao que seria um azul frio.

| Token | Valor | Uso |
| --- | --- | --- |
| `petroleo-500` | #105369 | Cor principal em fundo claro |
| `petroleo-700` | #0B3C4D | Blocos e superfícies escuras |
| `petroleo-900` | #091C24 | Fundo do tema escuro |
| `menta-400` | #3EE0AE | Ponto e destaque em fundo escuro |
| `menta-600` | #0E9B72 | Ponto em fundo claro |
| `creme` | #F4F1EA | Logotipo e texto sobre petróleo |
| `papel` | #F9F8F4 | Fundo claro das telas |
| `tinta` | #0B1F1A | Texto principal no tema claro |

**Degradê da marca.** Vertical, de cima para baixo, usado no ícone do app, na abertura e em cartões escuros:

```css
background: linear-gradient(180deg, #24869E 0%, #105369 20%, #0B3C4D 40%, #072632 60%, #091C24 100%);
```

O degradê e o logotipo são a parte mais marcante da marca. Em telas de trabalho, prefira cores chapadas e deixe o degradê para momentos de marca.

**Contraste.** Todos os pares de texto e fundo dos tokens semânticos passam de 4,5:1 nos temas claro e escuro. Bordas de campos passam de 3:1. A menta-600 sobre o papel tem 3,3:1: use só em elementos gráficos, nunca em texto. Para texto verde, use `accent-text`.

**Cor nunca sozinha.** Entradas, saídas e atrasos sempre vêm com palavra ou ícone, além da cor.

## Tipografia

Uma só família: **Sora**, gratuita no Google Fonts. Pesos usados: 400 (texto), 500 (rótulos) e 600 (títulos, valores e botões).

- Títulos e valores levam espaçamento entre letras negativo (`-0.02em` a `-0.03em`), já definido nos estilos.
- Valores em dinheiro usam números tabulares: `font-variant-numeric: tabular-nums`.
- Alternativa quando a Sora não carregar: `system-ui`.
- Escala completa nos estilos de texto de `tokens.json`: `display`, `titulo-1` a `titulo-4`, `corpo-lg`, `corpo`, `corpo-sm`, `rotulo`, `botao`, `valor-xl`, `valor`.

## Vidro (liquid glass)

Os componentes seguem o estilo de vidro líquido: superfícies translúcidas que desfocam o que está atrás, com brilho na borda de cima e sombra suave. Tudo que é botão, campo, etiqueta ou painel é vidro, sombras incluídas.

Receita de uma peça de vidro, nesta ordem:

1. Fundo `glass-fill` (tinta escura translúcida).
2. Desfoque do que está atrás: `backdrop-filter: blur(24px) saturate(180%)`.
3. Borda de 1 px em `glass-border` (`glass-border-control` nos campos).
4. Sombra `shadow-glass` (`shadow-glass-alto` para painéis flutuantes), que já traz o reflexo da borda de cima e o brilho interno.
5. Brilho `glass-sheen` em degradê de 160° no canto superior esquerdo, atrás do texto.

Regras:

- O vidro precisa de algo atrás dele para aparecer: o degradê da marca, formas coloridas ou uma imagem. Sobre fundo liso ele fica quase invisível.
- Texto claro (creme) em vidro; no botão principal, o vidro é tingido de menta (`glass-primary`) e o texto é tinta.
- A legibilidade vem do `glass-fill` escuro. Medi nas prévias dos componentes, nos pixels atrás do texto: texto a 4,8:1 ou mais e borda dos campos a 4,8:1 ou mais. Em telas reais, com imagens ou cores vivas atrás, é preciso conferir de novo.
- O efeito é feito com CSS (desfoque, transparência, brilho). Ele aproxima o vidro líquido da Apple, mas não faz a refração real da luz que o sistema da Apple faz.
- Em fundo claro, o vidro ainda não foi definido (veja Pendências).

## Forma e espaço

- Espaçamento em múltiplos de 4 px (`space-1` a `space-14`).
- Botões, tags e chips em pílula (`radius-pill`), campos com `radius-lg` (16 px), cartões e painéis com `radius-xl` (20 px).
- Alvos de toque de 44 px ou mais. Botões e campos do app têm 52 a 56 px de altura.
- Só há sombras de vidro (`shadow-glass`, `shadow-glass-alto`). O logotipo nunca leva sombra.

## Ícones (direção a desenvolver)

Ainda não há conjunto de ícones desenhado. A direção proposta é traço de 2 px, pontas e cantos arredondados, em grade de 24 px, na cor do texto. Pontas redondas combinam com o ponto do logotipo.

## Aplicações

As telas de abertura, de entrada e da tela inicial do celular, e o cartão de visita, estão na prancha "Settle - logomarca": https://claude.ai/artifact/61TrG5vkgxbd5eUZ2gPq6V

## Pendências

- Consultar o INPI para confirmar que o nome está livre como marca. Isso não foi verificado.
- Definir o vidro para fundo claro (hoje só existe para o degradê e fundos escuros).
- Atualizar as telas da prancha "Settle - logomarca" para o estilo de vidro (ainda usam os componentes antigos).
- Gerar os tamanhos de ícone exigidos por App Store e Google Play a partir de `settle-icone-app.svg`.
- Aprovar a frase de apoio e as regras de voz.
- Desenhar o conjunto de ícones.
