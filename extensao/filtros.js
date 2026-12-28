import { combina } from './pecas.js';

const semAcento = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const DIA = 24 * 60 * 60 * 1000;

function contemPalavra(titulo, palavra) {
  const literal = palavra.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${literal}([^a-z0-9]|$)`).test(titulo);
}

const ORDENS = {
  menor: (a, b) => (a.preco ?? Infinity) - (b.preco ?? Infinity) || 0,
  maior: (a, b) => (b.preco ?? -1) - (a.preco ?? -1),
  recentes: (a, b) => (b.data ?? 0) - (a.data ?? 0),
  oferta: (a, b) => (a.comparacao?.desvio ?? 9) - (b.comparacao?.desvio ?? 9),
};

const CONDICOES = {
  usado: (c) => !c.startsWith('novo'),
  excelente: (c) => c.includes('excelente'),
  bom: (c) => /\bbom\b/.test(c),
  novo: (c) => c.startsWith('novo'),
  todos: () => true,
};

const BENEFICIOS = {
  2: (ad) => ad.entrega,
  3: (ad) => ad.selos.some((s) => /frete gr/i.test(s)),
  4: (ad) => ad.selos.some((s) => /10x sem juros/i.test(s)),
};

// Confere tudo de novo aqui, sem depender só dos filtros do OLX.
export function filtrar(anuncios, f) {
  const excluir = semAcento(f.excluir ?? '').split(',').map((p) => p.trim()).filter(Boolean);
  const desde = f.periodo ? Date.now() - Number(f.periodo) * DIA : 0;
  const lista = anuncios.filter((ad) => {
    const titulo = semAcento(ad.titulo);
    return (ad.loja !== 'OLX' || ad.olxPay)
      && combina(f.termo, ad.titulo, ad.descricao)
      && (CONDICOES[f.condicao] ?? CONDICOES.usado)(semAcento(ad.condicao))
      && (BENEFICIOS[f.beneficio]?.(ad) ?? true)
      && (!f.precoMin || (ad.preco ?? 0) >= Number(f.precoMin))
      && (!f.precoMax || (ad.preco !== null && ad.preco <= Number(f.precoMax)))
      && (!f.vendedor || ad.profissional === (f.vendedor === 'loja'))
      && (!f.semDefeito || ad.laudo?.nivel !== 'defeito')
      && (!f.semVistos || !ad.visto)
      && (!f.baixou || ad.precoAntigo > ad.preco)
      && (!desde || ad.data >= desde)
      && !excluir.some((p) => contemPalavra(titulo, p));
  });
  return ORDENS[f.ordem] ? lista.sort(ORDENS[f.ordem]) : lista;
}

const temAlgum = (ad, grupo, marcados) => ad.ficha[grupo]?.some((v) => marcados.has(v)) ?? false;

// `escolhas` é um Map: nome do grupo -> Set de valores marcados.
// Dentro do grupo vale qualquer um; entre grupos, precisa passar em todos.
export function filtrarFicha(anuncios, escolhas, ignorar) {
  const ativos = [...escolhas].filter(([grupo, marcados]) => marcados.size && grupo !== ignorar);
  return anuncios.filter((ad) => ativos.every(([grupo, marcados]) => temAlgum(ad, grupo, marcados)));
}

const POR_ULTIMO = ['Características', 'Aceita trocas', 'Região (DDD)'];

// "512 GB" vem antes de "1 TB"; o que não é medida fica por quantidade de anúncios.
function medida(valor) {
  const m = /^(\d+(?:[.,]\d+)?)\s*(MB|GB|TB|MHz|GHz|W|Hz|polegadas)\b/i.exec(valor);
  if (!m) return null;
  const fator = { mb: 0.001, tb: 1000, ghz: 1000 }[m[2].toLowerCase()] ?? 1;
  return Number(m[1].replace(',', '.')) * fator;
}

// Conta, para cada grupo, quantos anúncios sobrariam ao marcar cada valor.
export function contarFicha(anuncios, escolhas) {
  const grupos = new Set([...escolhas.keys(), ...anuncios.flatMap((ad) => Object.keys(ad.ficha))]);
  const resultado = [];
  for (const grupo of grupos) {
    const contagem = new Map([...(escolhas.get(grupo) ?? [])].map((v) => [v, 0]));
    for (const ad of filtrarFicha(anuncios, escolhas, grupo)) {
      for (const valor of ad.ficha[grupo] ?? []) contagem.set(valor, (contagem.get(valor) ?? 0) + 1);
    }
    if (contagem.size < 2 && !escolhas.get(grupo)?.size) continue;
    const valores = [...contagem];
    const medidas = valores.every(([v]) => medida(v) !== null);
    valores.sort(medidas
      ? ([a], [b]) => medida(a) - medida(b)
      : ([a, x], [b, y]) => (a === 'Outros') - (b === 'Outros') || y - x || a.localeCompare(b, 'pt-BR'));
    resultado.push({ grupo, valores });
  }
  const lugar = ({ grupo }) => POR_ULTIMO.indexOf(grupo);
  return resultado.sort((a, b) => lugar(a) - lugar(b));
}
