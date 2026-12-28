// Conversa com o Enjoei: usa a mesma busca que a página dele faz e devolve anúncios no formato do OLX.

const BUSCA = 'https://enjusearch.enjoei.com.br/graphql';
const POR_PAGINA = 30;
const CONSULTA = `query searchProducts($term: String!, $first: Int, $after: String, $used: Boolean, $price_min: Float, $price_max: Float, $sort: SortSearchInput) {
  search(products: { term: $term, sort: $sort, filters: { used: $used, price_min: $price_min, price_max: $price_max } }) {
    products(first: $first, after: $after) {
      total
      edges { cursor node { id used path photo { image_public_id } title { name } price { original current } shipping { free type } } }
    }
  }
}`;

const ORDENS = {
  menor: { fields: ['price'], orders: ['asc'] },
  maior: { fields: ['price'], orders: ['desc'] },
};

// Para buscar uma categoria sem digitar nada. As que faltam aqui não têm um bom nome de busca.
const TERMOS = {
  'placas-de-video': 'placa de vídeo',
  processadores: 'processador',
  'memoria-ram': 'memória ram',
  armazenamento: 'ssd',
  'pecas-de-hardware': 'placa mãe',
  'computadores-e-desktops': 'pc gamer',
  notebooks: 'notebook',
  monitores: 'monitor',
};

// O Enjoei não separa hardware por tipo, então o tipo sai do título. A ordem importa:
// "pc gamer rtx 3060" é um computador, não uma placa de vídeo.
const TIPOS = [
  ['notebooks', 'Notebooks', /\b(notebook|laptop|macbook|ultrabook)\b/],
  ['computadores-e-desktops', 'Computadores e Desktops', /\b(pc|computador|desktop|setup|workstation|cpu gamer)\b/],
  ['pecas-de-hardware', 'Peças de Hardware', /\b(placa[- ]mae|fonte|cooler|water ?cooler|gabinete)\b/],
  ['placas-de-video', 'Placas de Vídeo', /\b(placa de video|gpu|geforce|radeon|rtx|gtx|rx ?\d{3,4})\b/],
  ['processadores', 'Processadores', /\b(processador|ryzen|xeon|core i\d|i[3579][- ]\d{4,5}\w*)\b/],
  ['memoria-ram', 'Memória RAM', /\b(memoria ram|ddr[2345]l?)\b/],
  ['armazenamento', 'Armazenamento', /\b(ssd|nvme|hd|hdd)\b/],
  ['monitores', 'Monitores', /\bmonitor\b/],
  ['perifericos-e-acessorios-de-computador', 'Periféricos e Acessórios de Computador', /\b(teclado|mouse|mousepad|headset|webcam)\b/],
  ['conectividade-e-dispositivos-de-rede', 'Conectividade e Dispositivos de Rede', /\b(roteador|switch de rede|repetidor|placa de rede)\b/],
];

export function tipoPeloTitulo(titulo) {
  const texto = titulo.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/\b(para|p\/) ?(pc|computador|desktop|notebook)\b/g, '');
  if (/\btv\b|\bplaca (principal|fonte|led|driver|de botoes)\b/.test(texto)) return null;
  const achado = TIPOS.find(([, , regra]) => regra.test(texto));
  return achado ? { categoria: achado[0], nome: achado[1] } : null;
}

// Diz por que o Enjoei não entra nesta busca, ou null se entra.
export function foraDoEnjoei(f) {
  if (f.estado) return 'não informa o estado';
  if (f.avaliado) return 'não informa a nota do vendedor';
  if (f.beneficio === '4') return 'não informa o parcelamento';
  if (!f.termo && !TERMOS[f.categoria]) return 'só entra nesta categoria se você digitar uma peça';
  return null;
}

function simplificar({ id, used, path, photo, title, price, shipping }) {
  const titulo = title?.name ?? '';
  const tipo = tipoPeloTitulo(titulo);
  return {
    loja: 'Enjoei',
    id: `enjoei-${id}`,
    codigo: String(id),
    titulo,
    preco: price?.current ?? null,
    precoAntigo: price?.original ?? null,
    condicao: used ? 'Usado' : 'Novo',
    categoria: tipo?.categoria ?? '',
    local: '',
    data: null,
    fotos: photo?.image_public_id ? [`https://photos.enjoei.com.br/public/500x500/${encodeURIComponent(photo.image_public_id)}`] : [],
    url: `https://www.enjoei.com.br/p/${encodeURIComponent(path)}`,
    ficha: tipo ? { 'Tipo de anúncio': [tipo.nome] } : {},
    entrega: shipping?.type !== 'hand_deliver',
    selos: shipping?.free ? ['Frete grátis'] : [],
  };
}

export function lerResposta(json, categoria) {
  const produtos = json?.data?.search?.products;
  if (!Array.isArray(produtos?.edges)) throw new Error('FORMATO');
  return {
    anuncios: produtos.edges.map((e) => e.node).filter((n) => n?.id && n.path).map(simplificar)
      .filter((ad) => !categoria || ad.categoria === categoria),
    total: produtos.total ?? 0,
    recebidos: produtos.edges.length,
    cursor: produtos.edges.at(-1)?.cursor,
  };
}

async function pedir(url, opcoes) {
  const resposta = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(30000), ...opcoes });
  if (resposta.status === 403 || resposta.status === 429) throw new Error('BLOQUEIO');
  if (resposta.status === 404 || resposta.status === 410) throw new Error('SAIU');
  if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
  return resposta.json();
}

export async function buscarNoEnjoei(f, cursor) {
  const variables = { term: f.termo || TERMOS[f.categoria], first: POR_PAGINA };
  if (cursor) variables.after = cursor;
  if (ORDENS[f.ordem]) variables.sort = ORDENS[f.ordem];
  if (f.precoMin) variables.price_min = Number(f.precoMin);
  if (f.precoMax) variables.price_max = Number(f.precoMax);
  // "novo" e "todos" são escolhas da tela, que não refazem a busca: por isso vêm os dois tipos
  const json = await pedir(BUSCA, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ operationName: 'searchProducts', query: CONSULTA, variables }),
  });
  return lerResposta(json, f.categoria);
}

export async function descricaoDoEnjoei(ad) {
  const { description } = await pedir(`https://pages.enjoei.com.br/products/${ad.codigo}/v2.json`);
  const texto = String(description ?? '').replace(/<br\s*\/?>/gi, '\n').trim();
  if (!texto) throw new Error('SEM_DESCRICAO');
  return texto;
}
