import { buscar } from './olx.js';
import { filtrar } from './filtros.js';

const form = document.querySelector('#busca');
const status = document.querySelector('#status');
const lista = document.querySelector('#lista');
const mais = document.querySelector('#mais');
const botao = form.querySelector('button');
const CHAVE = 'garimpo-filtros';
// Mudanças nestes campos só refiltram o que já foi carregado, sem nova consulta ao OLX.
const LOCAIS = ['condicao', 'excluir', 'entrega'];

for (const uf of 'AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO'.split(' ')) {
  form.estado.add(new Option(uf, uf.toLowerCase()));
}

const reais = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
let anuncios = new Map();
let consulta = null;
let controle = null;

const lerFiltros = () => ({ ...Object.fromEntries(new FormData(form)), entrega: form.entrega.checked });

function avisar(texto, erro = false) {
  status.textContent = texto;
  status.classList.toggle('erro', erro);
}

function el(tag, classe, texto) {
  const no = document.createElement(tag);
  no.className = classe;
  if (texto) no.textContent = texto;
  return no;
}

function cartao(ad) {
  const item = document.createElement('li');
  const link = document.createElement('a');
  Object.assign(link, { href: ad.url, target: '_blank', rel: 'noopener noreferrer' });
  const semFoto = () => el('div', 'foto vazia', 'Sem foto');
  const foto = ad.foto ? el('img', 'foto') : semFoto();
  if (ad.foto) {
    foto.addEventListener('error', () => foto.replaceWith(semFoto()), { once: true });
    Object.assign(foto, { loading: 'lazy', alt: '', src: ad.foto });
  }
  const corpo = el('div', 'corpo');
  const preco = el('div', 'preco', ad.preco === null ? 'Sem preço' : reais.format(ad.preco));
  if (ad.precoAntigo) preco.append(' ', el('s', '', reais.format(ad.precoAntigo)));
  const data = ad.data ? new Date(ad.data).toLocaleDateString('pt-BR') : '';
  corpo.append(
    preco,
    el('div', 'titulo', ad.titulo),
    el('div', 'detalhe', ad.condicao || 'Condição não informada'),
    el('div', 'detalhe', [ad.local, data].filter(Boolean).join(', ')),
    el('div', 'selos', ['OLX Pay', ...ad.selos].join(' · ')),
  );
  link.append(foto, corpo);
  item.append(link);
  return item;
}

function mostrar() {
  if (!consulta) return;
  const locais = lerFiltros();
  const filtros = { ...consulta.filtros };
  for (const nome of LOCAIS) filtros[nome] = locais[nome];
  const visiveis = filtrar([...anuncios.values()], filtros);
  lista.replaceChildren(...visiveis.map(cartao));
  mais.hidden = consulta.fim;
  if (!visiveis.length) avisar(`Nenhum dos ${anuncios.size} anúncios carregados passou nos filtros.`);
  else avisar(`${visiveis.length} anúncios mostrados, de ${anuncios.size} carregados.`);
}

const ERROS = {
  BLOQUEIO: 'O OLX recusou a consulta. Espere alguns minutos e abra olx.com.br normalmente antes de tentar de novo.',
  FORMATO: 'O OLX mudou o formato da página, e o arquivo olx.js precisa ser ajustado.',
};

async function carregar(atual) {
  controle?.abort();
  const meu = (controle = new AbortController());
  botao.disabled = mais.disabled = true;
  avisar('Buscando no OLX...');
  try {
    const pagina = atual.pagina + 1;
    const r = await buscar({ ...atual.filtros, pagina }, meu.signal);
    atual.pagina = pagina;
    const antes = anuncios.size;
    for (const ad of r.anuncios) anuncios.set(ad.id, ad);
    atual.fim = anuncios.size === antes || pagina * r.porPagina >= r.total;
    mostrar();
  } catch (e) {
    if (e.name === 'AbortError') return;
    console.error(e);
    avisar(ERROS[e.message] ?? 'Não consegui falar com o OLX. Confira a internet e tente de novo.', true);
  } finally {
    if (controle === meu) botao.disabled = mais.disabled = false;
  }
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const filtros = lerFiltros();
  filtros.termo = filtros.termo.trim();
  if (!filtros.termo) return;
  localStorage.setItem(CHAVE, JSON.stringify(filtros));
  anuncios = new Map();
  lista.replaceChildren();
  mais.hidden = true;
  consulta = { filtros, pagina: 0, fim: false };
  carregar(consulta);
});

for (const nome of LOCAIS) form[nome].addEventListener('input', () => { if (anuncios.size) mostrar(); });
mais.addEventListener('click', () => carregar(consulta));

try {
  for (const [nome, valor] of Object.entries(JSON.parse(localStorage.getItem(CHAVE)) ?? {})) {
    if (nome === 'entrega') form.entrega.checked = valor;
    else if (form[nome]) form[nome].value = valor;
  }
} catch {
  localStorage.removeItem(CHAVE);
}
form.termo.focus();
