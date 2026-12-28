import { buscar, montarUrl } from './olx.js';
import { filtrar } from './filtros.js';

const $ = (seletor) => document.querySelector(seletor);
const form = $('#busca');
const campos = form.elements;
const lista = $('#lista');
const mais = $('#mais');
const painel = $('#filtros');
const CHAVE = 'garimpo-preferencias';
// Mudar estes campos só refiltra o que já foi carregado, sem nova consulta ao OLX.
const LOCAIS = ['condicao', 'excluir', 'entrega'];
// Mudar estes refaz a busca no OLX.
const REMOTOS = ['categoria', 'estado', 'precoMin', 'precoMax', 'ordem'];
// Só o que costuma valer para qualquer peça fica guardado entre uma visita e outra.
const GUARDADOS = ['estado', 'condicao', 'excluir'];

const reais = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
let anuncios = new Map();
let consulta = null;

for (const uf of 'AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO'.split(' ')) {
  campos.estado.add(new Option(uf, uf.toLowerCase()));
}

const lerFiltros = () => ({ entrega: '', ...Object.fromEntries(new FormData(form)) });
const palavras = (texto) => texto.split(',').map((p) => p.trim()).filter(Boolean);
const nomeDaOpcao = (campo) => campos[campo].selectedOptions[0].text;

function el(tag, classe, texto) {
  const no = document.createElement(tag);
  if (classe) no.className = classe;
  if (texto) no.textContent = texto;
  return no;
}

function avisar(texto, erro = false) {
  $('#status').textContent = texto;
  $('#status').classList.toggle('erro', erro);
}

// ---------- Cartão ----------

function galeria(ad) {
  const moldura = el('div', 'moldura');
  moldura.append(el('span', 'condicao', ad.condicao.replace('Usado - ', 'Usado, ') || 'Condição não informada'));
  if (!ad.fotos.length) {
    moldura.classList.add('sem-foto');
    return moldura;
  }
  const foto = Object.assign(el('img'), { loading: 'lazy', alt: '' });
  foto.addEventListener('error', () => moldura.classList.add('sem-foto'));
  foto.addEventListener('load', () => moldura.classList.remove('sem-foto'));
  foto.src = ad.fotos[0];
  moldura.prepend(foto);
  if (ad.fotos.length === 1) return moldura;

  let atual = 0;
  const contador = el('span', 'contador', `1/${ad.fotos.length}`);
  const botao = (classe, nome, passo) => {
    const b = Object.assign(el('button', `seta ${classe}`), { type: 'button' });
    b.setAttribute('aria-label', `${nome} de ${ad.titulo}`);
    b.addEventListener('click', () => {
      atual = (atual + passo + ad.fotos.length) % ad.fotos.length;
      foto.src = ad.fotos[atual];
      contador.textContent = `${atual + 1}/${ad.fotos.length}`;
    });
    return b;
  };
  moldura.append(botao('volta', 'Foto anterior', -1), botao('vai', 'Próxima foto', 1), contador);
  return moldura;
}

function cartao(ad) {
  const item = el('li', 'cartao');
  const preco = el('p', 'preco', ad.preco === null ? 'Sem preço' : reais.format(ad.preco));
  if (ad.precoAntigo > ad.preco) preco.append(' ', el('s', '', reais.format(ad.precoAntigo)));
  const link = Object.assign(el('a', '', ad.titulo), { href: ad.url, target: '_blank', rel: 'noopener', title: ad.titulo });
  const titulo = el('h3');
  titulo.append(link);
  const texto = el('div', 'texto');
  const data = ad.data ? new Date(ad.data).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' }) : '';
  texto.append(
    preco,
    titulo,
    el('p', 'local', ad.local),
    el('p', 'rodape', data),
  );
  texto.lastChild.prepend(el('span', 'pay', ad.entrega ? 'OLX Pay com entrega' : 'OLX Pay'));
  item.append(galeria(ad), texto);
  return item;
}

// ---------- Tela de resultados ----------

function mostrarAtivos(f) {
  const etiquetas = [];
  const etiqueta = (texto, remover) => {
    const b = Object.assign(el('button', '', texto), { type: 'button' });
    b.setAttribute('aria-label', `Remover filtro ${texto}`);
    b.addEventListener('click', remover);
    etiquetas.push(b);
  };
  const limparCampo = (campo) => () => { campos[campo].value = ''; form.requestSubmit(); };
  if (f.categoria && f.termo) etiqueta(nomeDaOpcao('categoria'), limparCampo('categoria'));
  if (f.estado) etiqueta(nomeDaOpcao('estado'), limparCampo('estado'));
  if (f.precoMin) etiqueta(`A partir de ${reais.format(f.precoMin)}`, limparCampo('precoMin'));
  if (f.precoMax) etiqueta(`Até ${reais.format(f.precoMax)}`, limparCampo('precoMax'));
  if (f.condicao === 'excelente') etiqueta('Só usados excelentes', () => { campos.condicao.value = 'usado'; mostrar(); });
  if (f.condicao === 'todos') etiqueta('Usados e novos', () => { campos.condicao.value = 'usado'; mostrar(); });
  if (f.entrega) etiqueta('Só com entrega', () => { campos.entrega.checked = false; mostrar(); });
  for (const palavra of palavras(f.excluir)) {
    etiqueta(`Sem "${palavra}"`, () => {
      campos.excluir.value = palavras(campos.excluir.value).filter((p) => p !== palavra).join(', ');
      mostrar();
    });
  }
  $('#quantos').textContent = etiquetas.length ? `(${etiquetas.length})` : '';
  if (etiquetas.length > 1) {
    const tudo = Object.assign(el('button', 'tudo', 'Limpar tudo'), { type: 'button' });
    tudo.addEventListener('click', limparTudo);
    etiquetas.push(tudo);
  }
  $('#ativos').replaceChildren(...etiquetas);
}

function limparTudo() {
  const { termo, categoria } = consulta.filtros;
  form.reset();
  campos.termo.value = termo;
  if (!termo) campos.categoria.value = categoria; // sem termo, a categoria é a própria busca
  form.requestSubmit();
}

function mostrarPrecos(visiveis) {
  const valores = visiveis.map((ad) => ad.preco).filter((p) => p !== null).sort((a, b) => a - b);
  $('#precos').hidden = valores.length < 4;
  if (valores.length < 4) return;
  const [menor, meio, maior] = [valores[0], valores[valores.length >> 1], valores.at(-1)];
  $('#precos').textContent = `Preços de ${reais.format(menor)} a ${reais.format(maior)}. O valor do meio é ${reais.format(meio)}.`;
}

function mostrar() {
  const agora = lerFiltros();
  const filtros = { ...consulta.filtros };
  for (const nome of LOCAIS) filtros[nome] = agora[nome];
  guardar(filtros);
  mostrarAtivos(filtros);
  if (!consulta.pagina) return; // ainda esperando a primeira resposta
  const visiveis = filtrar([...anuncios.values()], filtros);
  lista.replaceChildren(...visiveis.map(cartao));
  mostrarPrecos(visiveis);
  mais.hidden = consulta.fim;
  if (!anuncios.size) avisar('O OLX não encontrou anúncios. Tente um nome mais curto, como "RTX 3060".');
  else if (!visiveis.length) avisar(`Nenhum dos ${anuncios.size} anúncios carregados passou nos filtros. Remova algum ou carregue mais.`);
  else avisar(`${visiveis.length} anúncios, de ${anuncios.size} carregados`);
}

// ---------- Busca ----------

const ERROS = {
  BLOQUEIO: 'O OLX recusou a consulta. Espere alguns minutos antes de tentar de novo.',
  FORMATO: 'O OLX mudou o formato da página, e o arquivo olx.js precisa ser ajustado.',
  TimeoutError: 'O OLX demorou demais para responder. Tente de novo.',
};

async function carregar(atual) {
  mais.disabled = true;
  avisar('Buscando no OLX...');
  try {
    const pagina = atual.pagina + 1;
    const r = await buscar({ ...atual.filtros, pagina });
    if (atual !== consulta) return; // outra busca começou no meio do caminho
    atual.pagina = pagina;
    const antes = anuncios.size;
    for (const ad of r.anuncios) anuncios.set(ad.id, ad);
    atual.fim = anuncios.size === antes || pagina * r.porPagina >= r.total;
    mostrar();
  } catch (e) {
    if (atual !== consulta) return;
    if (!anuncios.size) lista.replaceChildren();
    avisar(ERROS[e.message] ?? ERROS[e.name] ?? `Não consegui buscar no OLX (${e.message}). Tente de novo.`, true);
  } finally {
    if (atual === consulta) mais.disabled = false;
  }
}

function guardar(filtros) {
  localStorage.setItem(CHAVE, JSON.stringify(Object.fromEntries(GUARDADOS.map((n) => [n, filtros[n]]))));
}

form.addEventListener('submit', (evento) => {
  evento.preventDefault();
  const filtros = lerFiltros();
  filtros.termo = filtros.termo.trim();
  if (!filtros.termo && !filtros.categoria) {
    campos.termo.focus();
    return;
  }
  document.body.dataset.tela = 'resultado';
  $('#titulo').textContent = filtros.termo || nomeDaOpcao('categoria');
  $('#noOlx').href = montarUrl(filtros);
  $('#precos').hidden = true;
  mais.hidden = true;
  anuncios = new Map();
  lista.replaceChildren(...Array.from({ length: 8 }, () => el('li', 'espera')));
  consulta = { filtros, pagina: 0, fim: false };
  mostrar();
  carregar(consulta);
});

document.addEventListener('input', ({ target }) => { if (consulta && LOCAIS.includes(target.name)) mostrar(); });
document.addEventListener('change', ({ target }) => { if (consulta && REMOTOS.includes(target.name)) form.requestSubmit(); });
mais.addEventListener('click', () => carregar(consulta));

for (const atalho of document.querySelectorAll('#atalhos button')) {
  atalho.addEventListener('click', () => {
    campos.categoria.value = atalho.dataset.categoria;
    form.requestSubmit();
  });
}

// No computador os filtros ficam sempre abertos; em tela estreita começam fechados.
const telaLarga = matchMedia('(min-width: 861px)');
const ajustarPainel = () => { painel.open = telaLarga.matches; };
telaLarga.addEventListener('change', ajustarPainel);
ajustarPainel();

try {
  const salvos = JSON.parse(localStorage.getItem(CHAVE)) ?? {};
  for (const nome of GUARDADOS) if (typeof salvos[nome] === 'string') campos[nome].value = salvos[nome];
} catch {
  localStorage.removeItem(CHAVE);
}
campos.termo.focus();
