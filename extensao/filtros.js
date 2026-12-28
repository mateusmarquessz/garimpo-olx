const semAcento = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function contemPalavra(titulo, palavra) {
  const literal = palavra.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${literal}([^a-z0-9]|$)`).test(titulo);
}

const ORDENS = {
  menor: (a, b) => (a.preco ?? Infinity) - (b.preco ?? Infinity) || 0,
  maior: (a, b) => (b.preco ?? -1) - (a.preco ?? -1),
  recentes: (a, b) => (b.data ?? 0) - (a.data ?? 0),
};

// Confere tudo de novo aqui, sem depender só dos filtros do OLX.
export function filtrar(anuncios, f) {
  const excluir = semAcento(f.excluir ?? '').split(',').map((p) => p.trim()).filter(Boolean);
  const lista = anuncios.filter((ad) => {
    const condicao = semAcento(ad.condicao);
    const titulo = semAcento(ad.titulo);
    return ad.olxPay
      && (f.condicao === 'todos' || !condicao.startsWith('novo'))
      && (f.condicao !== 'excelente' || condicao.includes('excelente'))
      && (!f.entrega || ad.entrega)
      && (!f.precoMin || (ad.preco ?? 0) >= Number(f.precoMin))
      && (!f.precoMax || (ad.preco !== null && ad.preco <= Number(f.precoMax)))
      && !excluir.some((p) => contemPalavra(titulo, p));
  });
  return ORDENS[f.ordem] ? lista.sort(ORDENS[f.ordem]) : lista;
}
