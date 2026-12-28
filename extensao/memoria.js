// O que a extensão lembra entre uma visita e outra. Tudo fica só neste Chrome.

export function lerGuardado(chave, padrao) {
  try {
    return JSON.parse(localStorage.getItem(chave)) ?? padrao;
  } catch {
    return padrao;
  }
}

export function gravar(chave, valor) {
  try {
    localStorage.setItem(chave, JSON.stringify(valor));
  } catch {
    // sem espaço: a busca continua funcionando, só não lembra disso depois
  }
}

// ---------- Favoritos ----------

const FAVORITOS = 'garimpo-favoritos';
export const favoritos = new Map(lerGuardado(FAVORITOS, []));
export const salvarFavoritos = () => gravar(FAVORITOS, [...favoritos]);

export function alternarFavorito({ laudo, descricao, desvio, ...ad }) {
  if (!favoritos.delete(ad.id)) favoritos.set(ad.id, { ad, precoSalvo: ad.preco, saiu: false });
  salvarFavoritos();
  return favoritos.has(ad.id);
}

// Se um favorito aparece numa busca, o preço dele se atualiza de graça.
export function atualizarFavoritos(anuncios) {
  let mudou = false;
  for (const ad of anuncios) {
    const salvo = favoritos.get(ad.id);
    if (!salvo || (salvo.ad.preco === ad.preco && !salvo.saiu)) continue;
    salvo.ad.preco = ad.preco;
    salvo.saiu = false;
    mudou = true;
  }
  if (mudou) salvarFavoritos();
}

// ---------- Já vistos ----------

const VISTOS = 'garimpo-vistos';
export const vistos = new Set(lerGuardado(VISTOS, []));

export function marcarVisto(id) {
  vistos.delete(id);
  vistos.add(id);
  gravar(VISTOS, [...vistos].slice(-2000));
}

// ---------- Novos desde a última busca ----------

const BUSCAS = 'garimpo-buscas';
const MESMA_VISITA = 30 * 60 * 1000; // mexer nos filtros não conta como uma busca nova
const codigoDe = (ad) => (ad.loja === 'Enjoei' ? Number(ad.codigo) : 0);

// Devolve a marca da visita anterior, ou null se é a primeira vez.
export function marcaAnterior({ termo, categoria }, agora = Date.now()) {
  const chave = `${termo.toLowerCase()}|${categoria}`;
  const buscas = new Map(lerGuardado(BUSCAS, []));
  const antes = buscas.get(chave);
  const base = !antes ? null : agora - antes.ultima.quando > MESMA_VISITA ? antes.ultima : antes.base;
  buscas.delete(chave);
  buscas.set(chave, { base, ultima: { quando: agora, enjoei: antes?.ultima.enjoei ?? 0 } });
  gravar(BUSCAS, [...buscas].slice(-60));
  return base;
}

// O Enjoei não informa a data, mas numera os anúncios em ordem: guarda o maior número já visto.
export function anotarMaiorCodigo({ termo, categoria }, anuncios) {
  const chave = `${termo.toLowerCase()}|${categoria}`;
  const buscas = new Map(lerGuardado(BUSCAS, []));
  const busca = buscas.get(chave);
  if (!busca) return;
  busca.ultima.enjoei = anuncios.reduce((maior, ad) => Math.max(maior, codigoDe(ad)), busca.ultima.enjoei);
  gravar(BUSCAS, [...buscas]);
}

export function ehNovo(ad, base) {
  if (!base) return false;
  if (ad.loja === 'Enjoei') return base.enjoei > 0 && codigoDe(ad) > base.enjoei;
  return ad.data !== null && ad.data > base.quando;
}
