# Garimpo de Hardware

Busca hardware no OLX só com anúncios que aceitam OLX Pay. Projeto pessoal, sem vínculo com o OLX.

- **Site** (`index.html`): monta a busca e abre o OLX já filtrado. Não precisa instalar nada.
- **Extensão** (`extensao/`): mostra os anúncios na própria página, com filtros de condição e de palavras no título.

## Instalar a extensão

1. Abra `chrome://extensions` e ligue o Modo do desenvolvedor.
2. Clique em "Carregar sem compactação" e escolha a pasta `extensao`.
3. Clique no ícone Garimpo de Hardware.

A extensão lê a página de busca do OLX, uma consulta por clique. Se o OLX mudar a página, `extensao/olx.js` precisa ser ajustado.
