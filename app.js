import { montarUrl } from './extensao/olx.js';
import { filtrar } from './filtros.js';

const form = document.querySelector('#busca');
const status = document.querySelector('#status');
const lista = document.querySelector('#lista');
const mais = document.querySelector('#mais');
const instalar = document.querySelector('#instalar');
const noOlx = document.querySelector('#noOlx');
const sugestoes = document.querySelector('#sugestoes');
const painel = document.querySelector('#filtros');
const CHAVE = 'garimpo-filtros';
// Mudar estes campos só refiltra o que já foi carregado, sem nova consulta ao OLX.
const LOCAIS = ['condicao', 'excluir', 'entrega'];
// Mudar estes refaz a busca no OLX.
const REMOTOS = ['categoria', 'estado', 'precoMin', 'precoMax', 'ordem'];

for (const uf of 'AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO'.split(' ')) {
  form.estado.add(new Option(uf, uf.toLowerCase()));
}

const reais = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
let anuncios = new Map();
let consulta = null;

const temExtensao = () => Boolean(document.documentElement.dataset.garimpo);
const lerFiltros = () => Object.fromEntries(new FormData(form));

function avisar(texto, erro = false) {
  status.textContent = texto;
  status.classList.toggle('erro', erro);
}

// Manda o pedido para a extensão e espera a resposta com o mesmo número.
function pedirAnuncios(filtros) {
  return new Promise((resolver, rejeitar) => {
    const id = crypto.randomUUID();
    const encerrar = () => {
      clearTimeout(prazo);
      window.removeEventListener('message', receber);
    };
    const prazo = setTimeout(() => {
      encerrar();
      rejeitar(new Error('DEMOROU'));
    }, 30000);
    function receber({ source, data }) {
      if (source !== window || data?.garimpo !== 'resposta' || data.id !== id) return;
      encerrar();
      if (data.resultado) resolver(data.resultado);
      else rejeitar(new Error(data.erro));
    }
    window.addEventListener('message', receber);
    window.postMessage({ garimpo: 'pedido', id, filtros }, location.origin);
  });
}

function el(tag, classe, texto) {
  const no = document.createElement(tag);
  no.className = classe;
  if (texto) no.textContent = texto;
  return no;
}

function montarFoto(endereco) {
  const semFoto = () => el('div', 'foto vazia', 'Sem foto');
  if (!endereco) return semFoto();
  const foto = el('img', 'foto');
  foto.addEventListener('error', () => foto.replaceWith(semFoto()), { once: true });
  return Object.assign(foto, { loading: 'lazy', alt: '', src: endereco });
}

function cartao(ad) {
  const item = document.createElement('li');
  const link = document.createElement('a');
  Object.assign(link, { href: ad.url, target: '_blank', rel: 'noopener', title: ad.titulo });
  const corpo = el('div', 'corpo');
  const preco = el('div', 'preco', ad.preco === null ? 'Sem preço' : reais.format(ad.preco));
  if (ad.precoAntigo > ad.preco) preco.append(' ', el('s', '', reais.format(ad.precoAntigo)));
  corpo.append(
    preco,
    el('div', 'titulo', ad.titulo),
    el('div', 'detalhe', ad.local),
    el('div', 'detalhe', ad.data ? new Date(ad.data).toLocaleDateString('pt-BR') : ''),
    el('div', 'selos', ad.entrega ? 'OLX Pay com entrega' : 'OLX Pay'),
  );
  const moldura = el('div', 'moldura');
  moldura.append(montarFoto(ad.foto), el('span', 'condicao', ad.condicao.replace('Usado - ', 'Usado, ') || 'Condição não informada'));
  link.append(moldura, corpo);
  item.append(link);
  return item;
}

function mostrarEspera() {
  lista.replaceChildren(...Array.from({ length: 8 }, () => el('li', 'espera')));
}

function mostrar() {
  const agora = lerFiltros();
  const filtros = { ...consulta.filtros };
  for (const nome of LOCAIS) filtros[nome] = agora[nome];
  const visiveis = filtrar([...anuncios.values()], filtros);
  lista.replaceChildren(...visiveis.map(cartao));
  mais.hidden = consulta.fim;
  if (!anuncios.size) avisar('O OLX não encontrou anúncios para esta busca.');
  else if (!visiveis.length) avisar(`Nenhum dos ${anuncios.size} anúncios carregados passou nos filtros.`);
  else avisar(`${visiveis.length} anúncios mostrados, de ${anuncios.size} carregados.`);
}

const ERROS = {
  BLOQUEIO: 'O OLX recusou a consulta. Espere alguns minutos antes de tentar de novo.',
  FORMATO: 'O OLX mudou o formato da página, e a extensão precisa ser ajustada.',
  RECARREGAR: 'A extensão foi atualizada. Recarregue esta página.',
  DEMOROU: 'O OLX demorou demais para responder. Tente de novo.',
};

async function carregar(atual) {
  mais.disabled = true;
  avisar('Buscando no OLX...');
  try {
    const pagina = atual.pagina + 1;
    const r = await pedirAnuncios({ ...atual.filtros, pagina });
    if (atual !== consulta) return; // outra busca começou no meio do caminho
    atual.pagina = pagina;
    const antes = anuncios.size;
    for (const ad of r.anuncios) anuncios.set(ad.id, ad);
    atual.fim = anuncios.size === antes || pagina * r.porPagina >= r.total;
    mostrar();
  } catch (e) {
    if (atual !== consulta) return;
    if (!anuncios.size) lista.replaceChildren();
    avisar(ERROS[e.message] ?? `Não consegui buscar no OLX (${e.message}). Tente de novo.`, true);
  } finally {
    if (atual === consulta) mais.disabled = false;
  }
}

form.addEventListener('submit', (evento) => {
  evento.preventDefault();
  const filtros = lerFiltros();
  filtros.termo = filtros.termo.trim();
  if (!filtros.termo) return;
  localStorage.setItem(CHAVE, JSON.stringify(filtros));
  noOlx.href = montarUrl(filtros);
  noOlx.hidden = false;
  sugestoes.hidden = true;
  if (!temExtensao()) {
    instalar.hidden = false;
    avisar('Sem a extensão, use o link para ver os anúncios no OLX.');
    return;
  }
  anuncios = new Map();
  mostrarEspera();
  mais.hidden = true;
  consulta = { filtros, pagina: 0, fim: false };
  carregar(consulta);
});

for (const nome of LOCAIS) form[nome].addEventListener('input', () => { if (anuncios.size) mostrar(); });
for (const nome of REMOTOS) form[nome].addEventListener('change', () => { if (consulta) form.requestSubmit(); });
mais.addEventListener('click', () => carregar(consulta));

for (const botao of sugestoes.querySelectorAll('button')) {
  botao.addEventListener('click', () => {
    form.termo.value = botao.textContent;
    form.requestSubmit();
  });
}

document.querySelector('#limpar').addEventListener('click', () => {
  const { termo } = form;
  const texto = termo.value;
  form.reset();
  termo.value = texto;
  if (consulta) form.requestSubmit();
  else localStorage.removeItem(CHAVE);
});

// No computador os filtros ficam sempre abertos; no celular começam fechados.
const telaLarga = matchMedia('(min-width: 861px)');
const ajustarPainel = () => { painel.open = telaLarga.matches; };
telaLarga.addEventListener('change', ajustarPainel);
ajustarPainel();

try {
  for (const [nome, valor] of Object.entries(JSON.parse(localStorage.getItem(CHAVE)) ?? {})) {
    if (form.elements[nome] && typeof valor === 'string') form.elements[nome].value = valor;
  }
} catch {
  localStorage.removeItem(CHAVE);
}
instalar.hidden = temExtensao();
