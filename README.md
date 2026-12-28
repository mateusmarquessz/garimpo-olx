# Garimpo de Hardware

Extensão do Chrome que busca hardware usado no OLX e mostra só os anúncios que aceitam OLX Pay. Projeto pessoal, sem vínculo com o OLX.

## Instalar

1. Baixe o projeto em ZIP e extraia numa pasta que você não vá apagar.
2. Abra `chrome://extensions` e ligue o Modo do desenvolvedor.
3. Clique em "Carregar sem compactação" e escolha a pasta `extensao`.
4. Clique no ícone Garimpo de Hardware para abrir a busca.

O botão "Procurar defeitos" abre a página de cada anúncio, um por vez, e procura palavras como "não dá vídeo" ou "queimada". É um aviso, não uma garantia: confira sempre a descrição.

A extensão só consulta o OLX quando você busca, rola a lista ou pede a leitura das descrições. Se o OLX mudar a página dele, `extensao/olx.js` precisa ser ajustado.
