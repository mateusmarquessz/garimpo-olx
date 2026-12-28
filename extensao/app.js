import { analisar } from './laudo.js';
import { buscar, buscarDescricao, montarUrl } from './olx.js';
import { contarFicha, filtrar, filtrarFicha } from './filtros.js';

const $ = (seletor) => document.querySelector(seletor);
const form = $('#busca');
const campos = form.elements;
const lista = $('#lista');
const mais = $('#mais');
const painel = $('#filtros');
const CHAVE = 'garimpo-preferencias';
// Mudar estes campos só refiltra o que já foi carregado, sem nova consulta ao OLX.
const LOCAIS = ['semDefeito', 'condicao', 'excluir', 'vendedor', 'periodo', 'baixou'];
// Mudar estes refaz a busca no OLX.
const REMOTOS = ['categoria', 'estado', 'precoMin', 'precoMax', 'beneficio', 'avaliado', 'ordem'];
// Só o que costuma valer para qualquer peça fica guardado entre uma visita e outra.
const GUARDADOS = ['estado', 'condicao', 'excluir'];

const reais = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
let anuncios = new Map();
let consulta = null;
let naTela = [];
let cartoes = new Map(); // guarda os cartões prontos para não recriar as fotos a cada página
let escolhas = new Map(); // filtros da ficha técnica: grupo -> Set de valores
const abertos = new Set(['Tipo de anúncio', 'Memória de vídeo', 'Memória RAM', 'Chip de vídeo']);
const expandidos = new Set();
const POR_GRUPO = 6;

for (const uf of 'AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO'.split(' ')) {
  campos.estado.add(new Option(uf, uf.toLowerCase()));
}

const lerFiltros = () => ({ avaliado: '', baixou: '', semDefeito: '', ...Object.fromEntries(new FormData(form)) });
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

// ---------- Descrição e sinais de defeito ----------

const CHAVE_LIDAS = 'garimpo-descricoes';
const GUARDAR = 400; // descrições lembradas, para não pedir a mesma de novo
const POR_VEZ = 30;
const PAUSA = 1300; // respiro entre um anúncio e outro
let lendo = false;
let lidas = new Map();
try {
  lidas = new Map(JSON.parse(localStorage.getItem(CHAVE_LIDAS)) ?? []);
} catch {
  localStorage.removeItem(CHAVE_LIDAS);
}

function avaliar(ad) {
  ad.descricao = lidas.get(ad.id) ?? null;
  ad.laudo = analisar([ad.titulo, ad.descricao].filter(Boolean).join('\n'));
}

function guardarDescricao(ad, texto) {
  lidas.delete(ad.id);
  lidas.set(ad.id, texto.slice(0, 4000));
  lidas = new Map([...lidas].slice(-GUARDAR));
  localStorage.setItem(CHAVE_LIDAS, JSON.stringify([...lidas]));
  avaliar(ad);
}

const ROTULOS = { defeito: 'Sinal de defeito', atencao: 'Atenção', bom: 'Bom sinal', nada: 'Nada suspeito no texto' };

function preencherSinal(ad, botao) {
  const { nivel, achados } = ad.laudo;
  const mostrar = nivel === 'defeito' || nivel === 'atencao' || ad.descricao !== null;
  botao.className = `sinal ${mostrar ? nivel : 'pendente'}`;
  botao.replaceChildren(el('strong', '', mostrar ? ROTULOS[nivel] : 'Ler descrição'));
  if (mostrar && achados[nivel]) botao.append(el('span', '', achados[nivel][0].trecho));
}

function atualizarSinal(ad) {
  const botao = cartoes.get(ad.id)?.querySelector('.sinal');
  if (botao) preencherSinal(ad, botao);
}

async function lerUm(ad) {
  if (ad.descricao === null) guardarDescricao(ad, await buscarDescricao(ad));
  atualizarSinal(ad);
}

const ERROS_LEITURA = {
  BLOQUEIO: 'O OLX recusou a leitura. Espere alguns minutos antes de continuar.',
  SEM_DESCRICAO: 'Não achei a descrição na página do anúncio.',
  SAIU: 'Este anúncio saiu do ar.',
  TimeoutError: 'O OLX demorou demais para responder.',
};
const explicar = (e) => ERROS_LEITURA[e.message] ?? ERROS_LEITURA[e.name] ?? `Não consegui ler a descrição (${e.message}).`;

async function abrirDescricao(ad) {
  const janela = $('#descricao');
  $('#descTitulo').textContent = ad.titulo;
  $('#descTexto').textContent = 'Lendo a descrição...';
  janela.querySelector('a').href = ad.url;
  janela.dataset.id = ad.id;
  janela.showModal();
  let texto;
  try {
    await lerUm(ad);
    texto = destacar(ad.descricao);
  } catch (e) {
    texto = [explicar(e)];
  }
  if (janela.dataset.id === ad.id) $('#descTexto').replaceChildren(...texto);
}

// Marca na descrição as palavras que geraram o aviso.
function destacar(texto) {
  const { achados } = analisar(texto);
  const marcas = ['defeito', 'atencao'].flatMap((nivel) => achados[nivel].map((a) => ({ ...a, nivel }))).sort((a, b) => a.inicio - b.inicio);
  const partes = [];
  let ate = 0;
  for (const { inicio, fim, nivel } of marcas) {
    if (inicio < ate) continue;
    partes.push(texto.slice(ate, inicio), el('mark', nivel, texto.slice(inicio, fim)));
    ate = fim;
  }
  return [...partes, texto.slice(ate)];
}

function mostrarLeitura(visiveis) {
  if (lendo) return;
  const faltam = visiveis.filter((ad) => ad.descricao === null).length;
  $('#leitura').hidden = !visiveis.length;
  $('#ler').hidden = !faltam;
  $('#ler').textContent = faltam > POR_VEZ ? `Procurar defeitos em ${POR_VEZ} descrições` : `Procurar defeitos nas descrições (${faltam})`;
}

async function lerVarias() {
  if (lendo) {
    lendo = false; // o mesmo botão para a leitura
    return;
  }
  const daBusca = consulta;
  const fila = naTela.filter((ad) => ad.descricao === null).slice(0, POR_VEZ);
  lendo = true;
  $('#ler').textContent = 'Parar';
  let feitas = 0;
  let falhas = 0;
  let final = '';
  for (const ad of fila) {
    if (!lendo || consulta !== daBusca) break;
    $('#andamento').textContent = `Lendo ${feitas + falhas + 1} de ${fila.length}...`;
    try {
      await lerUm(ad);
      feitas++;
    } catch (e) {
      falhas++;
      if (e.message === 'BLOQUEIO' || (falhas >= 3 && !feitas)) {
        final = explicar(e);
        break;
      }
    }
    await new Promise((r) => setTimeout(r, PAUSA));
  }
  lendo = false;
  const ruins = fila.filter((ad) => ad.descricao !== null && ad.laudo.nivel === 'defeito').length;
  $('#andamento').textContent = consulta !== daBusca ? '' : [
    final,
    feitas ? `${feitas} lidas, ${ruins} com sinal de defeito.` : '',
    falhas && !final ? `${falhas} não deram para ler.` : '',
  ].filter(Boolean).join(' ');
  mostrar();
}

// ---------- Outros sites ----------

// Só abre a busca pronta em outra aba; nada é lido desses sites.
const OUTROS = {
  mercadolivre: (t) => `https://lista.mercadolivre.com.br/${encodeURIComponent(t.replace(/[\s/_]+/g, '-'))}_ITEM*CONDITION_2230581_NoIndex_True`,
  enjoei: (t) => `https://www.enjoei.com.br/s?q=${encodeURIComponent(t)}`,
  facebook: (t) => `https://www.facebook.com/marketplace/search/?query=${encodeURIComponent(t)}`,
};

function apontarOutros(termo) {
  for (const link of document.querySelectorAll('#outros a')) link.href = OUTROS[link.dataset.site](termo);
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
  const sinal = Object.assign(el('button', 'sinal'), { type: 'button' });
  sinal.addEventListener('click', () => abrirDescricao(ad));
  preencherSinal(ad, sinal);
  item.append(galeria(ad), texto, sinal);
  return item;
}

// ---------- Filtros da ficha técnica ----------

function marcar(grupo, valor, ligado) {
  const marcados = escolhas.get(grupo) ?? new Set();
  if (ligado) marcados.add(valor);
  else marcados.delete(valor);
  if (marcados.size) escolhas.set(grupo, marcados);
  else escolhas.delete(grupo);
  mostrar();
}

function grupoDaFicha({ grupo, valores }) {
  const caixa = el('details', 'grupo');
  caixa.open = abertos.has(grupo);
  caixa.addEventListener('toggle', () => { abertos[caixa.open ? 'add' : 'delete'](grupo); });
  const marcados = escolhas.get(grupo) ?? new Set();
  const cabe = expandidos.has(grupo) ? valores : valores.filter(([v], i) => i < POR_GRUPO || marcados.has(v));
  caixa.append(el('summary', '', grupo), ...cabe.map(([valor, quantos]) => {
    const linha = el('label', 'opcao');
    const campo = Object.assign(el('input'), { type: 'checkbox', checked: marcados.has(valor) });
    campo.dataset.chave = `${grupo}|${valor}`;
    campo.addEventListener('change', () => marcar(grupo, valor, campo.checked));
    linha.append(campo, el('span', 'valor', valor), el('span', 'quantos', String(quantos)));
    return linha;
  }));
  if (cabe.length < valores.length) {
    const ver = Object.assign(el('button', 'ver', `Ver mais ${valores.length - cabe.length}`), { type: 'button' });
    ver.addEventListener('click', () => { expandidos.add(grupo); mostrar(); });
    caixa.append(ver);
  }
  return caixa;
}

function mostrarFicha(candidatos) {
  const focado = document.activeElement?.dataset.chave; // a lista é refeita, então devolve o foco
  const grupos = contarFicha(candidatos, escolhas);
  const nota = el('p', 'nota', 'Ficha preenchida pelo vendedor. Quem deixou em branco some ao marcar.');
  $('#ficha').replaceChildren(...grupos.map(grupoDaFicha), ...(grupos.length ? [nota] : []));
  if (focado) [...document.querySelectorAll('[data-chave]')].find((n) => n.dataset.chave === focado)?.focus();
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
  const local = (campo, valor) => () => { campos[campo].value = valor; mostrar(); };
  const desmarcar = (campo) => { campos[campo].checked = false; };
  if (f.condicao !== 'usado') etiqueta(nomeDaOpcao('condicao'), local('condicao', 'usado'));
  for (const [grupo, marcados] of escolhas) {
    for (const valor of marcados) etiqueta(/^(Sim|Não)$/.test(valor) ? `${grupo}: ${valor}` : valor, () => marcar(grupo, valor, false));
  }
  const beneficio = { 2: 'Com entrega', 3: 'Frete grátis', 4: 'Até 10x sem juros' }[f.beneficio];
  if (beneficio) etiqueta(beneficio, () => { campos.beneficio.value = '1'; form.requestSubmit(); });
  if (f.avaliado) etiqueta('Mais de 4 estrelas', () => { desmarcar('avaliado'); form.requestSubmit(); });
  if (f.vendedor) etiqueta(nomeDaOpcao('vendedor'), local('vendedor', ''));
  if (f.periodo) etiqueta(nomeDaOpcao('periodo'), local('periodo', ''));
  if (f.semDefeito) etiqueta('Sem sinal de defeito', () => { desmarcar('semDefeito'); mostrar(); });
  if (f.baixou) etiqueta('Baixou de preço', () => { desmarcar('baixou'); mostrar(); });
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
  escolhas = new Map();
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
  const candidatos = filtrar([...anuncios.values()], filtros);
  mostrarFicha(candidatos);
  const visiveis = filtrarFicha(candidatos, escolhas);
  naTela = visiveis;
  mostrarLeitura(visiveis);
  lista.replaceChildren(...visiveis.map((ad) => {
    if (!cartoes.has(ad.id)) cartoes.set(ad.id, cartao(ad));
    return cartoes.get(ad.id);
  }));
  mostrarPrecos(visiveis);
  mais.hidden = consulta.fim;
  if (!anuncios.size) avisar('O OLX não encontrou anúncios. Tente um nome mais curto, como "RTX 3060".');
  else {
    const escondidos = anuncios.size - visiveis.length;
    const partes = [`${visiveis.length} na tela`];
    if (escondidos) partes.push(`${escondidos} escondidos pelos filtros`);
    partes.push(consulta.fim ? 'todos os do OLX já carregados' : `${anuncios.size} de ${consulta.total} do OLX carregados`);
    avisar(partes.join(', '));
  }
  agendarMais();
}

// ---------- Busca ----------

const MARGEM = 900; // começa a carregar antes de a pessoa chegar no fim
const SEGUIDAS = 4; // páginas em sequência sem a pessoa rolar, para não encher o OLX de pedidos
let espera = null;

// Carrega a próxima página quando o fim da lista está chegando.
function agendarMais() {
  clearTimeout(espera);
  espera = setTimeout(() => {
    if (!consulta || mais.hidden || mais.disabled || consulta.falhou) return;
    if (mais.getBoundingClientRect().top > innerHeight + MARGEM) return;
    if (consulta.seguidas >= SEGUIDAS) return;
    consulta.seguidas++;
    carregar(consulta);
  }, 700);
}

const ERROS = {
  BLOQUEIO: 'O OLX recusou a consulta. Espere alguns minutos antes de tentar de novo.',
  FORMATO: 'O OLX mudou o formato da página, e o arquivo olx.js precisa ser ajustado.',
  TimeoutError: 'O OLX demorou demais para responder. Tente de novo.',
};

async function carregar(atual) {
  mais.disabled = true;
  mais.textContent = 'Carregando...';
  if (!atual.pagina) avisar('Buscando no OLX...');
  try {
    const pagina = atual.pagina + 1;
    const r = await buscar({ ...atual.filtros, pagina });
    if (atual !== consulta) return; // outra busca começou no meio do caminho
    atual.pagina = pagina;
    atual.total = r.total;
    atual.falhou = false;
    mais.disabled = false;
    const antes = anuncios.size;
    for (const ad of r.anuncios) {
      if (anuncios.has(ad.id)) continue;
      avaliar(ad);
      anuncios.set(ad.id, ad);
    }
    atual.fim = anuncios.size === antes || pagina * r.porPagina >= r.total;
    mostrar();
  } catch (e) {
    if (atual !== consulta) return;
    atual.falhou = true; // só tenta de novo se a pessoa clicar
    if (!anuncios.size) lista.replaceChildren();
    avisar(ERROS[e.message] ?? ERROS[e.name] ?? `Não consegui buscar no OLX (${e.message}). Tente de novo.`, true);
  } finally {
    if (atual === consulta) {
      mais.disabled = false;
      mais.textContent = 'Carregar mais anúncios';
    }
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
  const mesmaBusca = consulta?.filtros.termo === filtros.termo && consulta.filtros.categoria === filtros.categoria;
  if (!mesmaBusca) {
    escolhas = new Map(); // a ficha de uma placa de vídeo não serve para um notebook
    $('#ficha').replaceChildren();
  }
  document.body.dataset.tela = 'resultado';
  $('#titulo').textContent = filtros.termo || nomeDaOpcao('categoria');
  $('#noOlx').href = montarUrl(filtros);
  apontarOutros($('#titulo').textContent);
  $('#precos').hidden = true;
  $('#leitura').hidden = true;
  $('#andamento').textContent = '';
  mais.hidden = true;
  anuncios = new Map();
  cartoes = new Map();
  lista.replaceChildren(...Array.from({ length: 8 }, () => el('li', 'espera')));
  consulta = { filtros, pagina: 0, total: 0, fim: false, falhou: false, seguidas: 0 };
  mostrar();
  carregar(consulta);
});

document.addEventListener('input', ({ target }) => { if (consulta && LOCAIS.includes(target.name)) mostrar(); });
document.addEventListener('change', ({ target }) => { if (consulta && REMOTOS.includes(target.name)) form.requestSubmit(); });
mais.addEventListener('click', () => {
  consulta.seguidas = 0;
  carregar(consulta);
});
addEventListener('scroll', () => {
  if (!consulta) return;
  consulta.seguidas = 0;
  agendarMais();
}, { passive: true });

$('#ler').addEventListener('click', lerVarias);
$('#descricao button').addEventListener('click', () => $('#descricao').close());
$('#descricao').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });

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
