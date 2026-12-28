// Compara o preço de um anúncio com o de outros da mesma peça.
import { gravar, lerGuardado } from './memoria.js';
import { modeloDe } from './pecas.js';

const CHAVE = 'garimpo-precos';
const MINIMO = 5; // com menos anúncios que isso, a comparação engana
const VALIDADE = 45 * 24 * 60 * 60 * 1000;

const tabela = new Map(lerGuardado(CHAVE, [])); // modelo -> [[id, preço, quando], ...]

export function anotarPrecos(anuncios, agora = Date.now()) {
  for (const ad of anuncios) {
    const modelo = ad.preco > 0 && ad.laudo?.nivel !== 'defeito' && modeloDe(ad.titulo);
    if (!modelo) continue;
    const linhas = (tabela.get(modelo) ?? []).filter(([id, , quando]) => id !== ad.id && agora - quando < VALIDADE);
    tabela.delete(modelo);
    tabela.set(modelo, [...linhas, [ad.id, ad.preco, agora]].slice(-120));
  }
  gravar(CHAVE, [...tabela].slice(-80));
}

export function compararPreco(ad) {
  const modelo = ad.preco > 0 ? modeloDe(ad.titulo) : null;
  const precos = (tabela.get(modelo) ?? []).filter(([id]) => id !== ad.id).map(([, preco]) => preco).sort((a, b) => a - b);
  if (precos.length < MINIMO) return null;
  const meio = precos[precos.length >> 1];
  return { modelo, meio, quantos: precos.length, desvio: (ad.preco - meio) / meio };
}
