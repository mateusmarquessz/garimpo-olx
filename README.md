# Garimpo de Hardware

Extensão do Chrome que busca hardware usado no OLX, só anúncios que aceitam OLX Pay, e no Enjoei. Projeto pessoal, sem vínculo com os sites.

## Instalar

1. Baixe o projeto em ZIP e extraia numa pasta que você não vá apagar.
2. Abra `chrome://extensions` e ligue o Modo do desenvolvedor.
3. Clique em "Carregar sem compactação" e escolha a pasta `extensao`.
4. Clique no ícone Garimpo de Hardware para abrir a busca.

Na busca, escolha "Com descrição" para ler os 50 primeiros anúncios antes de a lista aparecer, ou "Sem descrição" para só ver a lista. A leitura abre a página de cada anúncio, um por vez em cada site, e procura palavras como "não dá vídeo" ou "queimada". É um aviso, não uma garantia: confira sempre a descrição.

A extensão só consulta os sites quando você busca, rola a lista ou pede a leitura das descrições. Se o OLX mudar a página dele, `extensao/olx.js` precisa ser ajustado; para o Enjoei, é o `extensao/enjoei.js`.

Mercado Livre e Facebook aparecem só como links, porque não permitem leitura automática.
