// Procura no título e na descrição sinais de defeito. É leitura de palavras, não garantia:
// por isso sempre devolve o trecho, para a pessoa conferir.

// Mesmo tamanho do original, para a posição achada aqui valer no texto de verdade.
const simples = (t) => [...t].map((c) => {
  const s = c.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  return s.length === c.length ? s : c;
}).join('');

// Já dizem o problema sozinhas, com o "não" ou o "sem" fazendo parte.
const DEFEITO_DIRETO = [
  /\bnao (esta |ta )?(liga(ndo)?|funciona(ndo)?)\b(?! (para|pra|se)\b)/g,
  /\b(nao (da|deu|esta dando|ta dando|gera|sai)|sem( dar)?) (mais )?(video|imagem|sinal)\b/g,
  /\b(para|pra) (retirada|retirar|tirar|aproveitar|aproveitamento)( de| as)? pecas\b/g,
  /\b(para|pra) (conserto|consertar|arrumar|reparo)\b/g,
  /\bsucata\b/g,
  /\bdesliga(ndo)? (sozinh[oa]|do nada)\b/g,
  /\btela (azul|preta)\b/g,
];
// Só valem se não houver negação antes ("sem defeito", "nunca deu problema").
const DEFEITO = [
  /\bdefeitos?\b/g, /\bdefeituos[oa]s?\b/g, /\bproblemas?\b/g, /\bqueimad[oa]s?\b/g, /\bqueimou\b/g,
  /\bestragad[oa]s?\b/g, /\bquebrad[oa]s?\b/g, /\btrincad[oa]s?\b/g, /\bartefatos?\b/g, /\bartifacts?\b/g,
  /\bpinos? (tort|amassad|quebrad)[oa]s?\b/g, /\btravando\b/g, /\bsuperaquec\w*/g, /\bbad ?blocks?\b/g,
];
const ATENCAO_DIRETO = [
  /\bsem garantia\b/g, /\b(nao (foi )?(testad[oa]|testei)|sem (testar|teste))\b/g, /\bno estado\b/g,
];
const ATENCAO = [
  /\bminer(acao|ou|ando|ar|ada|ador|adora)\b/g, /\breball\w*/g, /\brecape?ad[oa]\b/g, /\boxida\w*/g,
  /\b(foi|ja) (reparad|consertad|arrumad)[oa]\b/g, /\bbarulh\w*/g, /\bruidos?\b/g, /\bmarcas? de uso\b/g,
];
const BOM = [/\btestad[oa]s?\b/g, /\bgarantia\b/g, /\bnota fiscal\b/g, /\bfuncionando (perfeitamente|100|normal\w*)/g];

const NEGACAO = /\b(sem|nenhum|nenhuma|nunca|nao|nem|zero|livre de)\b(?!.*\b(sem|nenhum|nenhuma|nunca|nao|nem|zero|livre de)\b)/;

function negado(texto, inicio, fronteira = /[.!?;\n]/) {
  const antes = texto.slice(Math.max(0, inicio - 60), inicio).split(fronteira).pop();
  const m = NEGACAO.exec(antes);
  if (!m) return false;
  const entre = antes.slice(m.index + m[0].length).trim();
  if (/\b(mas|porem|so que)\b/.test(entre)) return false;
  if (/\bcom$/.test(entre)) return /^((esta|ta|veio|vem) )?com$/.test(entre); // "não uso mais, está com defeito"
  const depoisDaVirgula = entre.includes(',') ? entre.slice(entre.indexOf(',') + 1) : '';
  return !/\b(com|esta|ta|tem|deu|apresenta|apresentou)\b/.test(depoisDaVirgula);
}

// "Compro placas com defeito" fala da peça de outra pessoa.
const deOutro = (texto, inicio) => /\b(compro|pego|aceito|troco)\b[^.!?;\n]*$/.test(texto.slice(Math.max(0, inicio - 45), inicio));

function trecho(original, inicio, fim) {
  let a = Math.max(0, inicio - 35);
  let b = Math.min(original.length, fim + 35);
  const linha = original.lastIndexOf('\n', inicio - 1) + 1; // não mistura o título com a descrição
  if (a && a > linha) a = original.indexOf(' ', a) + 1 || a;
  a = Math.min(inicio, Math.max(a, linha));
  if (b < original.length) b = Math.max(fim, original.lastIndexOf(' ', b));
  return `${a > linha ? '...' : ''}${original.slice(a, b).replace(/\s+/g, ' ').trim()}${b < original.length ? '...' : ''}`;
}

export function analisar(original) {
  const texto = simples(original);
  const achados = { defeito: [], atencao: [], bom: [] };
  const procurar = (regras, nivel, aceita = () => true) => {
    for (const regra of regras) {
      for (const m of texto.matchAll(regra)) {
        const fim = m.index + m[0].length;
        if (aceita(m.index)) achados[nivel].push({ inicio: m.index, fim, trecho: trecho(original, m.index, fim) });
      }
    }
  };
  const vale = (i) => !negado(texto, i) && !deOutro(texto, i);
  procurar(DEFEITO_DIRETO, 'defeito', (i) => !deOutro(texto, i));
  procurar(DEFEITO, 'defeito', vale);
  procurar(ATENCAO_DIRETO, 'atencao');
  procurar(ATENCAO, 'atencao', vale);
  procurar(BOM, 'bom', (i) => !negado(texto, i, /[.,!?;\n]/));
  const nivel = ['defeito', 'atencao', 'bom'].find((n) => achados[n].length) ?? 'nada';
  for (const lista of Object.values(achados)) lista.sort((a, b) => a.inicio - b.inicio);
  return { nivel, achados };
}
