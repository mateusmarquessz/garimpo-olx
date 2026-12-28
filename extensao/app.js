import { criarAlerta, LIMITE, listarAlertas, removerAlerta } from './alertas.js';
import { analisar } from './laudo.js';
import { buscarNoEnjoei, conferirNoEnjoei, descricaoDoEnjoei, foraDoEnjoei } from './enjoei.js';
import { alternarFavorito, anotarMaiorCodigo, atualizarFavoritos, ehNovo, favoritos, gravar, lerGuardado, marcaAnterior, marcarVisto, salvarFavoritos, vistos } from './memoria.js';
import { buscar, buscarDescricao, conferirNoOlx, montarUrl } from './olx.js';
import { modeloDe } from './pecas.js';
import { montarPerguntas } from './perguntas.js';
import { anotarPrecos, compararPreco } from './precos.js';
import { contarFicha, filtrar, filtrarFicha } from './filtros.js';

const $ = (seletor) => document.querySelector(seletor);
const form = $('#busca');
const campos = form.elements;
const lista = $('#lista');
const mais = $('#mais');
const painel = $('#filtros');
const CHAVE = 'garimpo-preferencias';
// Mudar estes campos só refiltra o que já foi carregado, sem nova consulta ao OLX.
const LOCAIS = ['semVistos', 'modo', 'semDefeito', 'condicao', 'excluir', 'vendedor', 'periodo', 'baixou'];
// Mudar estes refaz a busca no OLX.
const REMOTOS = ['siteOlx', 'siteEnjoei', 'categoria', 'estado', 'precoMin', 'precoMax', 'beneficio', 'avaliado', 'ordem'];
// Só o que costuma valer para qualquer peça fica guardado entre uma visita e outra.
const GUARDADOS = ['modo', 'estado', 'condicao', 'excluir'];

const reais = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
let anuncios = new Map();
let consulta = null;
let naTela = [];
let salvosNaTela = new Map();
let cartoes = new Map(); // guarda os cartões prontos para não recriar as fotos a cada página
let escolhas = new Map(); // filtros da ficha técnica: grupo -> Set de valores
const abertos = new Set(['Tipo de anúncio']);
const expandidos = new Set();
const POR_GRUPO = 6;

for (const uf of 'AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO'.split(' ')) {
  campos.estado.add(new Option(uf, uf.toLowerCase()));
}

const lerFiltros = () => ({ avaliado: '', baixou: '', semDefeito: '', semVistos: '', siteOlx: '', siteEnjoei: '', ...Object.fromEntries(new FormData(form)) });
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
const POR_VEZ = 50;
const PAUSA = 1300; // respiro entre um anúncio e outro do mesmo site
let leitura = null; // a leitura em andamento, se houver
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

const ROTULOS = { defeito: 'Sinal de defeito', atencao: 'Atenção', bom: 'Descrição boa', nada: 'Nada suspeito' };

function preencherSinal(ad, botao) {
  const { nivel, achados } = ad.laudo;
  const mostrar = nivel === 'defeito' || nivel === 'atencao' || ad.descricao !== null;
  botao.className = `sinal ${mostrar ? nivel : 'pendente'}`;
  botao.replaceChildren(el('strong', '', mostrar ? ROTULOS[nivel] : 'Ler descrição'));
  // o trecho só aparece quando é um aviso; o resto fica na janela da descrição
  if (nivel === 'defeito' || nivel === 'atencao') botao.append(el('span', '', achados[nivel][0].trecho));
}

function atualizarSinal(ad) {
  for (const cartao of cartoesDe(ad.id)) preencherSinal(ad, cartao.querySelector('.sinal'));
}

async function lerUm(ad) {
  if (ad.descricao === null) guardarDescricao(ad, await (ad.loja === 'OLX' ? buscarDescricao : descricaoDoEnjoei)(ad));
  atualizarSinal(ad);
}

const ERROS_LEITURA = {
  BLOQUEIO: 'O site recusou a leitura. Espere alguns minutos antes de continuar.',
  SEM_DESCRICAO: 'Não achei a descrição na página do anúncio.',
  SAIU: 'Este anúncio saiu do ar.',
  TimeoutError: 'O site demorou demais para responder.',
  TypeError: 'O Chrome não deixou abrir a página do anúncio. Recarregue a extensão em chrome://extensions ou confira a internet.',
};
const explicar = (e) => ERROS_LEITURA[e.message] ?? ERROS_LEITURA[e.name] ?? `Não consegui ler a descrição (${e.message}).`;

// ---------- Permissão ----------

// Quando os arquivos mudam mas a extensão não foi recarregada, o Chrome ainda usa as permissões antigas.
const PRECISA = { permissions: ['alarms', 'notifications', 'storage'], origins: ['https://*.olx.com.br/*', 'https://*.enjoei.com.br/*'] };
const naExtensao = globalThis.chrome?.permissions;

async function conferirPermissao() {
  if (naExtensao) $('#permissao').hidden = await naExtensao.contains(PRECISA);
}

$('#permissao button').addEventListener('click', async () => {
  const { host_permissions: sites = [], permissions = [] } = chrome.runtime.getManifest();
  const jaPrevistas = PRECISA.origins.every((o) => sites.includes(o)) && PRECISA.permissions.every((p) => permissions.includes(p));
  if (!jaPrevistas) chrome.runtime.reload();
  else {
    await naExtensao.request({ origins: PRECISA.origins });
    conferirPermissao();
  }
});
conferirPermissao();

async function abrirDescricao(ad) {
  const janela = $('#descricao');
  $('#descTitulo').textContent = ad.titulo;
  $('#descTexto').textContent = 'Lendo a descrição...';
  janela.querySelector('a').href = ad.url;
  janela.dataset.id = ad.id;
  $('#descPerguntas').hidden = true;
  $('#copiar').textContent = 'Copiar perguntas';
  $('#copiar').onclick = () => copiarPerguntas(ad);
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

async function copiarPerguntas(ad) {
  const texto = montarPerguntas(ad);
  $('#descPerguntas').textContent = texto;
  $('#descPerguntas').hidden = false;
  try {
    await navigator.clipboard.writeText(texto);
    $('#copiar').textContent = 'Copiado';
  } catch {
    $('#copiar').textContent = 'Selecione e copie';
  }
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
  if (leitura) return;
  const faltam = visiveis.filter((ad) => ad.descricao === null).length;
  $('#leitura').hidden = !visiveis.length;
  $('#ler').hidden = !faltam;
  $('#ler').textContent = faltam > POR_VEZ ? `Ler ${POR_VEZ} descrições` : `Ler ${faltam} ${faltam === 1 ? 'descrição' : 'descrições'}`;
}

function pararLeitura() {
  if (leitura) leitura.parar = true;
}

// Lê os anúncios de um site, um por vez, sempre pegando o próximo que ainda está na tela.
async function lerSite(esta, loja) {
  let seguidas = 0;
  while (!esta.parar && esta.tentados.size < POR_VEZ) {
    const ad = naTela.find((a) => a.loja === loja && a.descricao === null && !esta.tentados.has(a.id));
    if (!ad) return;
    esta.tentados.add(ad.id);
    try {
      await lerUm(ad);
      esta.lidos.push(ad);
      seguidas = 0;
      if (leitura === esta) mostrarAndamento(esta);
      if (consulta === esta.consulta && ad.laudo.nivel === 'defeito' && campos.semDefeito.checked) mostrar();
    } catch (e) {
      esta.falhas++;
      if (!esta.parar && leitura === esta) mostrarAndamento(esta);
      if (e.message === 'BLOQUEIO' || ++seguidas >= 3) { // para só este site; o outro continua
        esta.avisos.push(`${loja}: ${explicar(e)}`);
        return;
      }
    }
    await new Promise((r) => setTimeout(r, PAUSA));
  }
}

// Com descrição, a lista só aparece depois da leitura (ou quando a pessoa pede).
function preparar() {
  document.body.dataset.preparando = '';
  $('#preparo h3').textContent = 'Buscando anúncios';
  $('#preparo progress').removeAttribute('value');
  $('#passo').textContent = '';
}

function revelar() {
  if (!('preparando' in document.body.dataset)) return;
  delete document.body.dataset.preparando;
  agendarMais();
}

function mostrarAndamento(esta) {
  const feitas = esta.lidos.length + esta.falhas;
  const ruins = esta.lidos.filter((ad) => ad.laudo.nivel === 'defeito').length;
  const texto = `${feitas} de ${esta.total} lidas${ruins ? `, ${ruins} com sinal de defeito` : ''}`;
  $('#andamento').textContent = texto;
  $('#passo').textContent = texto;
  $('#preparo h3').textContent = 'Lendo as descrições';
  Object.assign($('#preparo progress'), { max: esta.total, value: feitas });
}

async function lerVarias() {
  const faltam = naTela.filter((ad) => ad.descricao === null);
  if (!faltam.length) return;
  const esta = { consulta, parar: false, total: Math.min(POR_VEZ, faltam.length), tentados: new Set(), lidos: [], falhas: 0, avisos: [] };
  leitura = esta;
  $('#ler').hidden = false;
  $('#ler').textContent = 'Parar';
  mostrarAndamento(esta);
  await Promise.all([...new Set(faltam.map((ad) => ad.loja))].map((loja) => lerSite(esta, loja)));
  if (leitura !== esta) return; // outra busca já tomou o lugar desta
  leitura = null;
  const ruins = esta.lidos.filter((ad) => ad.laudo.nivel === 'defeito').length;
  $('#andamento').textContent = [
    esta.lidos.length ? `${esta.lidos.length} lidas, ${ruins} com sinal de defeito.` : '',
    esta.falhas ? `${esta.falhas} não deram para ler.` : '',
    ...esta.avisos,
  ].filter(Boolean).join(' ');
  mostrar();
}

// ---------- Outros sites ----------

// Só abre a busca pronta em outra aba; nada é lido desses sites.
const OUTROS = {
  mercadolivre: (t) => `https://lista.mercadolivre.com.br/${encodeURIComponent(t.replace(/[\s/_]+/g, '-'))}_ITEM*CONDITION_2230581_NoIndex_True`,
  facebook: (t) => `https://www.facebook.com/marketplace/search/?query=${encodeURIComponent(t)}`,
};

function apontarOutros(termo) {
  for (const link of document.querySelectorAll('#outros [data-site]')) link.href = OUTROS[link.dataset.site](termo);
}

// ---------- Cartão ----------

function galeria(ad) {
  const moldura = el('div', 'moldura');
  const selos = el('div', 'selos');
  selos.append(el('span', '', ad.loja));
  if (ad.novo) selos.append(el('span', 'novo', 'Novo'));
  moldura.append(selos, coracao(ad));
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

const cartoesDe = (id) => [cartoes.get(id), salvosNaTela.get(id)].filter(Boolean);

function pintarCoracao(botao, ad) {
  const salvo = favoritos.has(ad.id);
  botao.setAttribute('aria-pressed', String(salvo));
  botao.setAttribute('aria-label', `${salvo ? 'Tirar dos' : 'Guardar nos'} favoritos: ${ad.titulo}`);
}

function coracao(ad) {
  const botao = Object.assign(el('button', 'coracao'), { type: 'button' });
  botao.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.3a4.3 4.3 0 0 1 7.5 2.7c0 5.4-7.5 10-7.5 10z"/></svg>';
  pintarCoracao(botao, ad);
  botao.addEventListener('click', () => {
    alternarFavorito(ad);
    for (const item of cartoesDe(ad.id)) pintarCoracao(item.querySelector('.coracao'), ad);
    contarSalvos();
  });
  return botao;
}

// "30% abaixo" ao lado do preço, só quando a diferença importa.
function pintarOferta(item, ad) {
  const selo = item.querySelector('.oferta');
  const c = ad.comparacao;
  const quanto = c ? Math.round(Math.abs(c.desvio) * 100) : 0;
  const tipo = !c || (c.desvio > -0.12 && c.desvio < 0.2) ? '' : c.desvio > 0 ? 'caro' : c.desvio <= -0.45 ? 'suspeito' : 'bom';
  selo.className = `oferta ${tipo}`;
  selo.textContent = { '': '', caro: `${quanto}% acima`, bom: `${quanto}% abaixo`, suspeito: `${quanto}% abaixo, desconfie` }[tipo];
  selo.title = tipo ? `O preço do meio de ${c.quantos} anúncios de ${c.modelo} é ${reais.format(c.meio)}` : '';
}

function cartao(ad) {
  const item = el('li', 'cartao');
  item.classList.toggle('visto', vistos.has(ad.id));
  const preco = el('p', 'preco', ad.preco === null ? 'Sem preço' : reais.format(ad.preco));
  preco.append(el('span', 'oferta'));
  if (ad.precoAntigo > ad.preco) preco.firstChild.after(' ', el('s', '', reais.format(ad.precoAntigo)));
  const link = Object.assign(el('a', '', ad.titulo), { href: ad.url, target: '_blank', rel: 'noopener', title: ad.titulo });
  const abriu = () => {
    marcarVisto(ad.id);
    for (const c of cartoesDe(ad.id)) c.classList.add('visto');
  };
  link.addEventListener('click', abriu);
  link.addEventListener('auxclick', (e) => { if (e.button === 1) abriu(); });
  const titulo = el('h3');
  titulo.append(link);
  const texto = el('div', 'texto');
  const detalhes = [ad.condicao.replace('Usado - ', '') || 'Condição não informada', ad.entrega ? ad.local : ad.local || 'só em mãos'];
  texto.append(preco, titulo, el('p', 'local', detalhes.filter(Boolean).join(', ')));
  const sinal = Object.assign(el('button', 'sinal'), { type: 'button' });
  sinal.addEventListener('click', () => abrirDescricao(ad));
  preencherSinal(ad, sinal);
  item.append(galeria(ad), texto, sinal);
  pintarOferta(item, ad);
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
  if (Boolean(f.siteOlx) !== Boolean(f.siteEnjoei)) {
    etiqueta(f.siteOlx ? 'Só OLX' : 'Só Enjoei', () => { campos.siteOlx.checked = campos.siteEnjoei.checked = true; form.requestSubmit(); });
  }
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
  if (f.semVistos) etiqueta('Sem os já vistos', () => { desmarcar('semVistos'); mostrar(); });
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
  const modo = campos.modo.value;
  form.reset();
  campos.modo.value = modo;
  escolhas = new Map();
  campos.termo.value = termo;
  if (!termo) campos.categoria.value = categoria; // sem termo, a categoria é a própria busca
  form.requestSubmit();
}

function precoDoMeio(visiveis) {
  const valores = visiveis.map((ad) => ad.preco).filter((p) => p !== null).sort((a, b) => a - b);
  return valores.length < 4 ? '' : `, preço do meio ${reais.format(valores[valores.length >> 1])}`;
}

function mostrar() {
  const agora = lerFiltros();
  const filtros = { ...consulta.filtros };
  for (const nome of LOCAIS) filtros[nome] = agora[nome];
  guardar(filtros);
  mostrarAtivos(filtros);
  if (!consulta.pronta) return; // ainda esperando a primeira resposta
  for (const ad of anuncios.values()) {
    ad.comparacao = compararPreco(ad);
    ad.visto = vistos.has(ad.id);
  }
  const candidatos = filtrar([...anuncios.values()], filtros);
  mostrarFicha(candidatos);
  const visiveis = filtrarFicha(candidatos, escolhas);
  naTela = visiveis;
  mostrarLeitura(visiveis);
  lista.replaceChildren(...visiveis.map((ad) => {
    if (!cartoes.has(ad.id)) cartoes.set(ad.id, cartao(ad));
    pintarOferta(cartoes.get(ad.id), ad);
    return cartoes.get(ad.id);
  }));
  mais.hidden = consulta.fontes.every((fonte) => fonte.fim);
  contar(visiveis);
  $('#avisar').hidden = !globalThis.chrome?.storage;
  agendarMais();
}

function contar(visiveis) {
  const { fontes, foraEnjoei } = consulta;
  const falhas = fontes.filter((fonte) => fonte.erro).map((fonte) => fonte.erro);
  const partes = [];
  if (anuncios.size) {
    partes.push(`${visiveis.length} ${visiveis.length === 1 ? 'anúncio' : 'anúncios'}${precoDoMeio(visiveis)}.`);
  } else if (!falhas.length) partes.push('Nenhum anúncio encontrado. Tente um nome mais curto, como "RTX 3060".');
  if (foraEnjoei) partes.push(`O Enjoei ficou de fora: ${foraEnjoei}.`);
  avisar([...partes, ...falhas].join(' '), falhas.length > 0);
}

// ---------- Busca ----------

const FONTES = {
  OLX: (filtros, fonte) => buscar({ ...filtros, pagina: fonte.pagina + 1 }).then((r) => ({ ...r, recebidos: r.porPagina })),
  Enjoei: (filtros, fonte) => buscarNoEnjoei(filtros, fonte.cursor),
};

function escolherFontes(f) {
  const nenhum = !f.siteOlx && !f.siteEnjoei; // tudo desmarcado vale como tudo marcado
  const foraEnjoei = f.siteEnjoei || nenhum ? foraDoEnjoei(f) : null;
  const nomes = [];
  if (f.siteOlx || nenhum || foraEnjoei) nomes.push('OLX');
  if ((f.siteEnjoei || nenhum) && !foraEnjoei) nomes.push('Enjoei');
  return { foraEnjoei, fontes: nomes.map((nome) => ({ nome, pagina: 0, lidos: 0, total: 0, fim: false, erro: '' })) };
}

const MARGEM = 900; // começa a carregar antes de a pessoa chegar no fim
const SEGUIDAS = 4; // páginas em sequência sem a pessoa rolar, para não encher os sites de pedidos
let espera = null;

// Carrega a próxima página quando o fim da lista está chegando.
function agendarMais() {
  clearTimeout(espera);
  espera = setTimeout(() => {
    if (!consulta || mais.hidden || mais.disabled || 'preparando' in document.body.dataset || 'salvos' in document.body.dataset) return;
    if (!consulta.fontes.some((fonte) => !fonte.fim && !fonte.erro)) return; // com erro, só se a pessoa clicar
    if (mais.getBoundingClientRect().top > innerHeight + MARGEM) return;
    if (consulta.seguidas >= SEGUIDAS) return;
    consulta.seguidas++;
    carregar(consulta);
  }, 700);
}

const ERROS = {
  BLOQUEIO: (site) => `O ${site} recusou a consulta. Espere alguns minutos antes de tentar de novo.`,
  FORMATO: (site) => `O ${site} mudou o formato dos dados, e a extensão precisa ser ajustada.`,
  TimeoutError: (site) => `O ${site} demorou demais para responder. Tente de novo.`,
};
const explicarBusca = (site, e) => (ERROS[e.message] ?? ERROS[e.name])?.(site) ?? `Não consegui buscar no ${site} (${e.message}).`;

async function lerFonte(atual, fonte) {
  try {
    const r = await FONTES[fonte.nome](atual.filtros, fonte);
    fonte.pagina++;
    fonte.total = r.total;
    fonte.cursor = r.cursor;
    fonte.lidos += r.recebidos;
    const novos = r.anuncios.filter((ad) => !anuncios.has(ad.id));
    // no Enjoei uma página inteira pode cair no filtro de categoria sem ser o fim da lista
    fonte.fim = fonte.lidos >= r.total || !r.recebidos || (fonte.nome === 'OLX' && !novos.length);
    return novos;
  } catch (e) {
    fonte.erro = explicarBusca(fonte.nome, e);
    return [];
  }
}

// Quem busca por menor preço ou com limite só vê uma ponta dos preços. Aí uma busca comum,
// no máximo uma vez por dia para cada peça, dá a referência do que é normal.
const pontaDosPrecos = (f) => Boolean(f.precoMin || f.precoMax || ['menor', 'maior'].includes(f.ordem));

async function buscarReferencia(atual) {
  const f = atual.filtros;
  const modelo = modeloDe(f.termo);
  if (!modelo || !pontaDosPrecos(f)) return;
  const feitas = new Map(lerGuardado('garimpo-referencias', []));
  if (Date.now() - (feitas.get(modelo) ?? 0) < 24 * 60 * 60 * 1000) return;
  const comum = { ...f, precoMin: '', precoMax: '', ordem: 'relevancia' };
  const respostas = await Promise.allSettled(atual.fontes.filter((fonte) => !fonte.erro)
    .map(({ nome }) => FONTES[nome](comum, { pagina: 0 })));
  const achados = respostas.flatMap((r) => r.value?.anuncios ?? []);
  if (!achados.length) return;
  for (const ad of achados) avaliar(ad);
  anotarPrecos(achados);
  gravar('garimpo-referencias', [...feitas.set(modelo, Date.now())].slice(-80));
  if (atual === consulta) mostrar();
}

// Pede uma página a cada site ao mesmo tempo e intercala os anúncios. Se um falhar, o outro aparece.
async function carregar(atual) {
  mais.disabled = true;
  mais.textContent = 'Carregando...';
  const vez = atual.fontes.filter((fonte) => !fonte.fim && !fonte.erro);
  if (!atual.pronta) avisar(`Buscando no ${vez.map((fonte) => fonte.nome).join(' e no ')}...`);
  const listas = await Promise.all(vez.map((fonte) => lerFonte(atual, fonte)));
  if (atual !== consulta) return; // outra busca começou no meio do caminho
  for (let i = 0; i < Math.max(0, ...listas.map((l) => l.length)); i++) {
    for (const ad of listas.map((l) => l[i]).filter(Boolean)) {
      avaliar(ad);
      ad.novo = ehNovo(ad, atual.base);
      anuncios.set(ad.id, ad);
    }
  }
  const chegaram = listas.flat();
  if (!pontaDosPrecos(atual.filtros)) anotarPrecos(chegaram);
  atualizarFavoritos(chegaram);
  anotarMaiorCodigo(atual.filtros, chegaram);
  const primeira = !atual.pronta;
  atual.pronta = true;
  mais.disabled = false;
  mais.textContent = 'Carregar mais anúncios';
  mostrar();
  if (!primeira) return;
  await buscarReferencia(atual);
  if (atual !== consulta) return;
  if (campos.modo.value === 'com') await lerVarias();
  if (atual === consulta) revelar();
}

function guardar(filtros) {
  localStorage.setItem(CHAVE, JSON.stringify(Object.fromEntries(GUARDADOS.map((n) => [n, filtros[n]]))));
}

// Os filtros da abertura são os mesmos da lateral: só mudam de lugar na primeira busca.
function abrirResultado() {
  document.body.dataset.tela = 'resultado';
  for (const bloco of document.querySelectorAll('#comeco > [data-vai]')) {
    $(`[data-lugar="${bloco.dataset.vai}"]`).replaceWith(bloco);
  }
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
  abrirResultado();
  delete document.body.dataset.preparando;
  delete document.body.dataset.salvos;
  if (filtros.modo === 'com') preparar();
  $('#titulo').textContent = filtros.termo || nomeDaOpcao('categoria');
  $('#noOlx').href = montarUrl(filtros);
  apontarOutros($('#titulo').textContent);
  $('#leitura').hidden = true;
  $('#andamento').textContent = '';
  mais.hidden = true;
  pararLeitura();
  leitura = null;
  naTela = [];
  anuncios = new Map();
  cartoes = new Map();
  lista.replaceChildren(...Array.from({ length: 8 }, () => el('li', 'espera')));
  consulta = { filtros, pronta: false, seguidas: 0, base: marcaAnterior(filtros), ...escolherFontes(filtros) };
  $('#avisar').hidden = true;
  $('#avisar').disabled = false;
  $('#avisar').textContent = 'Avisar quando aparecer novo';
  mostrar();
  carregar(consulta);
});

document.addEventListener('input', ({ target }) => { if (consulta && LOCAIS.includes(target.name)) mostrar(); });
document.addEventListener('change', ({ target }) => { if (consulta && REMOTOS.includes(target.name)) form.requestSubmit(); });
// Trocar o modo com a lista aberta já começa ou para a leitura, sem refazer a busca.
document.addEventListener('change', ({ target }) => {
  if (target.name !== 'modo' || !consulta?.pronta) return;
  if (target.value === 'sem') pararLeitura();
  else if (!leitura) lerVarias();
});
mais.addEventListener('click', () => {
  for (const fonte of consulta.fontes) fonte.erro = '';
  consulta.seguidas = 0;
  carregar(consulta);
});
addEventListener('scroll', () => {
  if (!consulta) return;
  consulta.seguidas = 0;
  agendarMais();
}, { passive: true });

$('#ler').addEventListener('click', () => (leitura ? pararLeitura() : lerVarias()));
$('#preparo button').addEventListener('click', revelar);
$('#fechar').addEventListener('click', () => $('#descricao').close());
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

// ---------- Salvos: favoritos e avisos ----------

let conferindo = false;

function contarSalvos() {
  $('#verSalvos').textContent = favoritos.size ? `Salvos (${favoritos.size})` : 'Salvos';
}

function situacao({ ad, precoSalvo, saiu }) {
  if (saiu) return ['saiu', 'Saiu do ar'];
  if (ad.preco === null || precoSalvo === null || ad.preco === precoSalvo) return ['', 'Mesmo preço de quando salvou'];
  const diferenca = reais.format(Math.abs(ad.preco - precoSalvo));
  return ad.preco < precoSalvo ? ['baixou', `Baixou ${diferenca}`] : ['', `Subiu ${diferenca}`];
}

function mostrarFavoritos() {
  salvosNaTela = new Map();
  $('#listaFavoritos').replaceChildren(...[...favoritos.values()].reverse().map((salvo) => {
    const ad = { ...salvo.ad };
    avaliar(ad);
    ad.comparacao = compararPreco(ad);
    const item = cartao(ad);
    const [classe, texto] = situacao(salvo);
    item.querySelector('.texto').append(el('p', `situacao ${classe}`, texto));
    salvosNaTela.set(ad.id, item);
    return item;
  }));
  $('#conferirFavoritos').parentElement.hidden = !favoritos.size;
}

async function mostrarAlertas() {
  const temChrome = Boolean(globalThis.chrome?.storage);
  $('#blocoAlertas').hidden = !temChrome;
  if (!temChrome) return;
  const alertas = await listarAlertas();
  $('#listaAlertas').replaceChildren(...alertas.map((alerta) => {
    const item = el('li');
    const quando = alerta.conferido
      ? `Conferido ${new Date(alerta.conferido).toLocaleString('pt-BR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`
      : 'Ainda não conferido';
    const texto = el('div');
    texto.append(el('strong', '', alerta.nome), el('p', '', [quando + '.', alerta.erro].filter(Boolean).join(' ')));
    const abrir = Object.assign(el('button', '', 'Ver busca'), { type: 'button' });
    abrir.addEventListener('click', () => abrirAlerta(alerta));
    const tirar = Object.assign(el('button', '', 'Remover'), { type: 'button' });
    tirar.setAttribute('aria-label', `Remover aviso: ${alerta.nome}`);
    tirar.addEventListener('click', async () => { await removerAlerta(alerta.id); mostrarAlertas(); });
    item.append(texto, abrir, tirar);
    return item;
  }));
  $('#conferirAlertas').parentElement.hidden = !alertas.length;
}

function abrirAlerta({ filtros, escolhas: guardadas }) {
  for (const [nome, valor] of Object.entries(filtros)) {
    const campo = campos[nome];
    if (!campo) continue;
    if (campo.type === 'checkbox') campo.checked = Boolean(valor);
    else campo.value = valor;
  }
  campos.ordem.value = 'recentes';
  form.requestSubmit();
  escolhas = new Map(guardadas.map(([grupo, valores]) => [grupo, new Set(valores)]));
}

$('#verSalvos').addEventListener('click', () => {
  abrirResultado();
  document.body.dataset.salvos = '';
  mostrarFavoritos();
  mostrarAlertas();
  scrollTo(0, 0);
});
$('#voltar').addEventListener('click', () => {
  if (!consulta) location.href = 'index.html';
  delete document.body.dataset.salvos;
});

// Abre cada favorito, um por vez, para ver se saiu do ar ou mudou de preço.
$('#conferirFavoritos').addEventListener('click', async () => {
  if (conferindo) return;
  conferindo = true;
  $('#conferirFavoritos').disabled = true;
  const bloqueados = new Set();
  let semPreco = 0;
  let falhas = 0;
  let feitos = 0;
  for (const salvo of [...favoritos.values()]) {
    $('#resultadoFavoritos').textContent = `Conferindo ${++feitos} de ${favoritos.size}...`;
    if (bloqueados.has(salvo.ad.loja)) { falhas++; continue; }
    try {
      const preco = await (salvo.ad.loja === 'OLX' ? conferirNoOlx : conferirNoEnjoei)(salvo.ad);
      salvo.saiu = false;
      if (preco) salvo.ad.preco = preco;
      else semPreco++;
    } catch (e) {
      if (e.message === 'SAIU') salvo.saiu = true;
      else falhas++;
      if (e.message === 'BLOQUEIO') bloqueados.add(salvo.ad.loja);
    }
    await new Promise((r) => setTimeout(r, PAUSA));
  }
  salvarFavoritos();
  mostrarFavoritos();
  $('#resultadoFavoritos').textContent = [
    'Pronto.',
    semPreco && `${semPreco} no ar, mas sem achar o preço atual.`,
    falhas && `${falhas} não deram para conferir.`,
  ].filter(Boolean).join(' ');
  $('#conferirFavoritos').disabled = false;
  conferindo = false;
});

$('#avisar').addEventListener('click', async () => {
  const f = { ...consulta.filtros, ...Object.fromEntries(LOCAIS.map((n) => [n, lerFiltros()[n]])) };
  const nome = [f.termo || nomeDaOpcao('categoria'), f.precoMax && `até ${reais.format(f.precoMax)}`].filter(Boolean).join(' ');
  $('#avisar').disabled = true;
  try {
    await criarAlerta(nome, f, escolhas);
    $('#avisar').textContent = 'Aviso criado';
  } catch (e) {
    $('#avisar').textContent = e.message === 'LIMITE' ? `Limite de ${LIMITE} avisos. Remova um em Salvos.` : 'Não consegui criar o aviso';
  }
});

$('#conferirAlertas').addEventListener('click', async () => {
  const botao = $('#conferirAlertas');
  botao.disabled = true;
  $('#resultadoAlertas').textContent = 'Conferindo...';
  const r = await chrome.runtime.sendMessage('conferir').catch(() => ({ erro: true }));
  $('#resultadoAlertas').textContent = r?.erro || !r ? 'Não consegui conferir agora.'
    : r.novos ? `${r.novos} ${r.novos === 1 ? 'anúncio novo' : 'anúncios novos'}. O Chrome mostrou a notificação.` : 'Nada novo por enquanto.';
  mostrarAlertas();
  setTimeout(() => { botao.disabled = false; }, 60000); // não dá para ficar clicando sem parar
});

contarSalvos();
const pedido = new URLSearchParams(location.search).get('alerta');
if (pedido && globalThis.chrome?.storage) {
  listarAlertas().then((alertas) => {
    const alerta = alertas.find((a) => a.id === pedido);
    if (alerta) abrirAlerta(alerta);
  });
}
