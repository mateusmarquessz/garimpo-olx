// Entende de qual peça um título está falando.
import { tipoPeloTitulo } from './enjoei.js';

const limpar = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// Acessório e sucata usam o nome da peça, mas não têm o preço dela.
const NAO_E_A_PECA = /\b(caixa|suporte|cabo|backplate|dissipador|adaptador|ventoinhas?|fans?|bracket|riser|water ?block|sucata|defeito|queimad[oa]|retirada|conserto|troco|compro|kit)\b/;

const REGRAS = {
  'placas-de-video': /\b(rtx|gtx|gt|rx|arc)[ -]*([ab]?\d{3,4})\s*(ti super|ti|super|xtx|xt|gre)?\b/g,
  processadores: /\b(?:(ryzen) ?([3579]) ?(?:pro )?(\d{4}(?:x3d|xt|x|gt|ge|g|f)?)|(i[3579])[- ]?(\d{4,5}(?:kf|ks|k|f|t)?)|(xeon) (e\d)[- ]?(\d{4} ?(?:v\d)?))\b/g,
};

function capacidade(texto) {
  const pente = /\b(\d) ?x ?(\d{1,2}) ?gb\b/.exec(texto);
  if (pente) return `${pente[1] * pente[2]} GB`;
  const todas = [...new Set([...texto.matchAll(/\b(\d{1,4}) ?(gb|tb)\b/g)].map((m) => `${m[1]} ${m[2].toUpperCase()}`))];
  return todas.length === 1 ? todas[0] : null;
}

// "Placa de vídeo Asus RTX 3060 Ti 8GB" vira "RTX 3060 TI". Devolve null quando não dá para ter certeza.
export function modeloDe(titulo) {
  const texto = limpar(titulo).replace(/\b(com|na|e|sem|\+) (a |sua )?caixa\b/g, '');
  const tipo = tipoPeloTitulo(titulo)?.categoria;
  if (!tipo || NAO_E_A_PECA.test(texto)) return null;
  if (tipo === 'memoria-ram') {
    const ddr = /\bddr\d/.exec(texto)?.[0];
    const tamanho = capacidade(texto);
    return ddr && tamanho ? `Memória ${/notebook|sodimm|so-dimm/.test(texto) ? 'de notebook ' : ''}${ddr.toUpperCase()} ${tamanho}` : null;
  }
  if (tipo === 'armazenamento') {
    const tamanho = capacidade(texto);
    const nome = /nvme|m\.?2/.test(texto) ? 'SSD NVMe' : /ssd/.test(texto) ? 'SSD' : null;
    return nome && tamanho ? `${nome} ${tamanho}` : null;
  }
  if (!REGRAS[tipo]) return null;
  // placa e processador no mesmo título é conjunto, não a peça sozinha
  if (tipo === 'placas-de-video' && texto.match(REGRAS.processadores)) return null;
  const modelos = new Set([...texto.matchAll(REGRAS[tipo])].map((m) => m.slice(1).filter(Boolean).join(' ').replace(/\s+/g, ' ').toUpperCase()));
  return modelos.size === 1 ? [...modelos][0] : null;
}

// ---------- O anúncio é da peça que a pessoa pediu? ----------

const semSufixo = (modelo) => modelo.replace(/(?<=\d{3}) ?[a-z][a-z0-9 ]*$/, '');

function modelosEm(texto) {
  return Object.values(REGRAS).flatMap((regra) => [...texto.matchAll(regra)].map((m) => m.slice(1).filter(Boolean).join(' ').replace(/\s+/g, ' ')));
}

// Só recusa quando o texto diz claramente outra coisa: pediu DDR4 e está escrito DDR3,
// pediu 3060 e só fala em 3070. Se o anúncio não informa, ele continua na lista.
export function combina(termo, titulo, descricao = '') {
  const pedido = limpar(termo ?? '');
  const nome = limpar(titulo);
  const tudo = `${nome} ${limpar(descricao ?? '')}`;

  const ddr = /\bddr ?(\d)/.exec(pedido)?.[1];
  if (ddr) {
    // "DDR400" é a velocidade de uma DDR1, não uma DDR4
    const lerDdr = (t) => [...t.matchAll(/\bddr ?(\d{3})\b|\bddr ?([1-5])(?=l?\b|\d{4})|\bpc ?([2-5])l?\b/g)]
      .map((m) => (m[1] ? '1' : m[2] ?? m[3]));
    const ditas = lerDdr(nome).length ? lerDdr(nome) : lerDdr(tudo);
    if (ditas.length && !ditas.includes(ddr)) return false;
  }

  const oferecidos = modelosEm(nome);
  if (oferecidos.length) {
    const pedidos = modelosEm(pedido);
    const numeros = pedido.match(/\b\d{4,5}\b/g) ?? [];
    const serve = pedidos.length
      // "3060 ti" exige o Ti; "3060" aceita qualquer 3060
      ? pedidos.some((p) => oferecidos.some((o) => (p === semSufixo(p) ? semSufixo(o) === p : o === p)))
      : !numeros.length || numeros.some((n) => nome.includes(n));
    if (!serve) return false;
  }

  const tamanho = capacidade(pedido);
  if (tamanho && ['memoria-ram', 'armazenamento', 'placas-de-video'].includes(tipoPeloTitulo(titulo)?.categoria)) {
    const dito = capacidade(nome);
    if (dito && dito !== tamanho) return false;
  }
  return true;
}
