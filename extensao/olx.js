// Conversa com o OLX: monta o endereço da busca e transforma a página em uma lista de anúncios.

const PARAMS_ORDEM = {
  relevancia: {},
  recentes: { sf: '1' },
  menor: { sp: '1' },
  maior: { sp: '2' },
};

export function montarUrl({ termo, categoria, estado, precoMin, precoMax, beneficio, avaliado, ordem, pagina }) {
  const caminho = ['informatica', categoria, estado && `estado-${estado}`].filter(Boolean).join('/');
  const url = new URL(`https://www.olx.com.br/${caminho}`);
  const params = {
    q: termo,
    opst: beneficio || '1', // 1 = "Pague online", o filtro de OLX Pay do próprio OLX
    ps: precoMin,
    pe: precoMax,
    gsr: avaliado, // anunciantes com mais de 4 estrelas
    ...PARAMS_ORDEM[ordem],
    o: pagina > 1 ? pagina : '',
  };
  for (const [nome, valor] of Object.entries(params)) {
    if (valor) url.searchParams.set(nome, valor);
  }
  return url.href;
}

// A página do OLX traz os dados em vários <script>self.__next_f.push([1,"..."])</script>.
function juntarDados(html) {
  let texto = '';
  for (const [, trecho] of html.matchAll(/self\.__next_f\.push\((\[[\s\S]*?\])\)<\/script>/g)) {
    try {
      const parte = JSON.parse(trecho)[1];
      if (typeof parte === 'string') texto += parte;
    } catch {
      // trecho que não é JSON puro: não contém anúncios
    }
  }
  return texto;
}

// Lê a lista que começa em `inicio`, respeitando colchetes que aparecem dentro de textos.
function lerLista(texto, inicio) {
  let nivel = 0;
  let dentroDeTexto = false;
  for (let i = inicio; i < texto.length; i++) {
    const c = texto[i];
    if (dentroDeTexto) {
      if (c === '\\') i++;
      else if (c === '"') dentroDeTexto = false;
    } else if (c === '"') dentroDeTexto = true;
    else if (c === '[' || c === '{') nivel++;
    else if ((c === ']' || c === '}') && --nivel === 0) return JSON.parse(texto.slice(inicio, i + 1));
  }
  throw new Error('lista de anúncios incompleta');
}

export function paraNumero(preco) {
  const digitos = String(preco ?? '').replace(/,\d{2}$/, '').replace(/\D/g, '');
  return digitos ? Number(digitos) : null;
}

function linkSeguro(link, dominio) {
  try {
    const url = new URL(link);
    const doOlx = url.hostname === dominio || url.hostname.endsWith(`.${dominio}`);
    return url.protocol === 'https:' && doOlx ? url.href : null;
  } catch {
    return null;
  }
}

// Usa a versão menor da foto, a mesma que o OLX mostra na lista dele.
function miniatura(imagem) {
  const link = linkSeguro(imagem.originalWebp ?? imagem.original, 'olx.com.br');
  return link && link.replace('/images/', '/thumbs700x500/');
}

// O OLX usa nomes diferentes para a mesma coisa em cada categoria.
const NOMES_DA_FICHA = {
  info_graphic_card_manufacturer: 'Chip de vídeo',
  info_computer_graphic_card_brand: 'Chip de vídeo',
  info_notebooks_graphic_card_brand: 'Chip de vídeo',
  info_graphic_card_vram: 'Memória de vídeo',
};
const FORA_DA_FICHA = /^(category|donate)$|condition/;

// Junta as características que o vendedor preencheu: { "Memória RAM": ["16 GB"], ... }
function montarFicha(ad) {
  const ficha = {};
  if (ad.categoryName) ficha['Tipo de anúncio'] = [ad.categoryName];
  for (const { name, label, value } of ad.properties ?? []) {
    if (!name || !label || !value || FORA_DA_FICHA.test(name)) continue;
    const grupo = NOMES_DA_FICHA[name] ?? label;
    const valores = name.endsWith('_features') ? String(value).split(',').map((v) => v.trim()) : [String(value)];
    ficha[grupo] = [...new Set([...(ficha[grupo] ?? []), ...valores])];
  }
  if (ad.locationDetails?.ddd) ficha['Região (DDD)'] = [`${ad.locationDetails.ddd} ${ad.locationDetails.uf}`];
  return ficha;
}

function simplificar(ad) {
  const condicao = ad.properties?.find((p) => /condition/i.test(p.name) || p.label === 'Condição')?.value;
  const local = ad.locationDetails;
  return {
    loja: 'OLX',
    id: String(ad.listId),
    titulo: ad.subject ?? '',
    preco: paraNumero(ad.priceValue ?? ad.price),
    precoAntigo: paraNumero(ad.oldPrice),
    condicao: condicao ?? '',
    categoria: ad.categoryName ?? '',
    local: local?.municipality ? `${local.municipality} - ${local.uf}` : (ad.location ?? ''),
    data: ad.date ? ad.date * 1000 : null,
    fotos: (ad.images ?? []).map(miniatura).filter(Boolean),
    url: linkSeguro(ad.url, 'olx.com.br'),
    ficha: montarFicha(ad),
    profissional: ad.professionalAd === true,
    olxPay: ad.olxPay?.enabled === true,
    entrega: ad.olxDelivery?.enabled === true,
    selos: (ad.olxPay?.transactionalBadges ?? []).map((s) => s.text).filter(Boolean),
  };
}

export function lerPagina(html) {
  const dados = juntarDados(html);
  const marca = /"ads":\[(?=\{|\])/.exec(dados);
  if (!marca) throw new Error('FORMATO');
  const brutos = lerLista(dados, marca.index + '"ads":'.length);
  return {
    // o OLX mistura propagandas na lista; elas não têm listId
    anuncios: brutos.filter((ad) => ad.listId && ad.subject).map(simplificar).filter((ad) => ad.url),
    total: Number(/"totalOfAds":(\d+)/.exec(dados)?.[1] ?? 0),
    porPagina: Number(/"pageSize":(\d+)/.exec(dados)?.[1] ?? 50),
  };
}

export async function buscar(filtros) {
  const resposta = await fetch(montarUrl(filtros), {
    credentials: 'include',
    signal: AbortSignal.timeout(30000),
  });
  if (resposta.status === 403 || resposta.status === 429) throw new Error('BLOQUEIO');
  if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
  return lerPagina(await resposta.text());
}

// ---------- Descrição de um anúncio ----------

// Percorre um JSON e devolve o texto do anúncio, onde quer que ele esteja.
function procurarTexto(no, id) {
  if (!no || typeof no !== 'object') return null;
  if (!Array.isArray(no)) {
    const doAnuncio = [no.listId, no.list_id, no.adId].some((v) => String(v) === id)
      || /Product|Offer|Vehicle/.test(String(no['@type'] ?? ''));
    const texto = no.body ?? no.description;
    if (doAnuncio && typeof texto === 'string' && texto.trim() && !texto.startsWith('$')) return texto;
  }
  for (const filho of Object.values(no)) {
    const achado = procurarTexto(filho, id);
    if (achado) return achado;
  }
  return null;
}

function tentarJson(texto, id) {
  try {
    return procurarTexto(JSON.parse(texto), id);
  } catch {
    return null;
  }
}

export function lerDescricao(html, id) {
  const pagina = new DOMParser().parseFromString(html, 'text/html');
  const candidatos = [
    () => tentarJson(pagina.querySelector('#initial-data')?.dataset.json, id),
    () => tentarJson(pagina.querySelector('#__NEXT_DATA__')?.textContent, id),
    () => {
      const textos = [...juntarDados(html).matchAll(/"body":("(?:[^"\\]|\\.)*")/g)].map((m) => JSON.parse(m[1]));
      return textos.filter((t) => !t.startsWith('$')).sort((a, b) => b.length - a.length)[0];
    },
    () => [...pagina.querySelectorAll('script[type="application/ld+json"]')]
      .map((s) => tentarJson(s.textContent, id)).find(Boolean),
    () => pagina.querySelector('[data-section="description"], [data-testid="ad-description"]')?.innerHTML,
    () => pagina.querySelector('meta[property="og:description"]')?.content,
  ];
  for (const tentar of candidatos) {
    const texto = tentar();
    if (!texto) continue;
    const limpo = new DOMParser().parseFromString(texto.replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/\n/g, '&#10;'), 'text/html');
    const pronto = limpo.body.textContent.replace(/\n{3,}/g, '\n\n').trim();
    if (pronto) return pronto;
  }
  throw new Error('SEM_DESCRICAO');
}

export async function buscarDescricao(ad) {
  const resposta = await fetch(ad.url, { credentials: 'include', signal: AbortSignal.timeout(20000) });
  if (resposta.status === 403 || resposta.status === 429) throw new Error('BLOQUEIO');
  if (resposta.status === 404 || resposta.status === 410) throw new Error('SAIU');
  if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
  return lerDescricao(await resposta.text(), ad.id);
}

// ---------- Preço atual de um anúncio salvo ----------

function procurarPreco(no, id) {
  if (!no || typeof no !== 'object') return null;
  if (!Array.isArray(no)) {
    if ([no.listId, no.list_id, no.adId].some((v) => String(v) === id)) {
      const preco = paraNumero(no.priceValue ?? no.price);
      if (preco) return preco;
    }
    if (/Offer/.test(String(no['@type'] ?? '')) && no.price) return Math.round(Number(no.price)) || null;
  }
  for (const filho of Object.values(no)) {
    const achado = procurarPreco(filho, id);
    if (achado) return achado;
  }
  return null;
}

export function lerPreco(html, id) {
  const pagina = new DOMParser().parseFromString(html, 'text/html');
  const blocos = [
    pagina.querySelector('#initial-data')?.dataset.json,
    pagina.querySelector('#__NEXT_DATA__')?.textContent,
    ...[...pagina.querySelectorAll('script[type="application/ld+json"]')].map((s) => s.textContent),
  ];
  for (const bloco of blocos) {
    try {
      const preco = procurarPreco(JSON.parse(bloco), id);
      if (preco) return preco;
    } catch {
      // bloco ausente ou que não é JSON
    }
  }
  return null;
}

// null quer dizer que o anúncio está no ar, mas o preço não foi encontrado.
export async function conferirNoOlx(ad) {
  const resposta = await fetch(ad.url, { credentials: 'include', signal: AbortSignal.timeout(20000) });
  if (resposta.status === 403 || resposta.status === 429) throw new Error('BLOQUEIO');
  if (resposta.status === 404 || resposta.status === 410) throw new Error('SAIU');
  if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
  return lerPreco(await resposta.text(), ad.id);
}
