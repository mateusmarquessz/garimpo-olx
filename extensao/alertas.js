// Buscas salvas que o Chrome confere sozinho. Usado pela página e pelo fundo da extensão.
import { buscarNoEnjoei, foraDoEnjoei } from './enjoei.js';
import { filtrar, filtrarFicha } from './filtros.js';
import { analisar } from './laudo.js';
import { buscar } from './olx.js';

export const LIMITE = 5;
export const INTERVALO = 6 * 60; // minutos: quatro conferidas por dia
const DESCANSO = 24 * 60 * 60 * 1000; // depois de uma recusa, o OLX fica um dia em paz
const PAUSA = 4000;

const ler = async () => (await chrome.storage.local.get('alertas')).alertas ?? [];
const gravar = (alertas) => chrome.storage.local.set({ alertas });
export const listarAlertas = ler;

export async function ajustarAlarme() {
  const tem = (await ler()).length > 0;
  const existe = await chrome.alarms.get('conferir');
  if (tem && !existe) await chrome.alarms.create('conferir', { periodInMinutes: INTERVALO });
  if (!tem && existe) await chrome.alarms.clear('conferir');
}

export async function criarAlerta(nome, filtros, escolhas, agora = Date.now()) {
  const alertas = await ler();
  const igual = JSON.stringify(filtros);
  if (alertas.some((a) => JSON.stringify(a.filtros) === igual)) return; // esta busca já tem aviso
  if (alertas.length >= LIMITE) throw new Error('LIMITE');
  alertas.push({
    id: String(agora), nome, filtros,
    escolhas: [...escolhas].map(([grupo, valores]) => [grupo, [...valores]]),
    desde: { OLX: agora, Enjoei: agora }, avisados: [], conferido: null, erro: '',
  });
  await gravar(alertas);
  await ajustarAlarme();
}

export async function removerAlerta(id) {
  await gravar((await ler()).filter((a) => a.id !== id));
  await ajustarAlarme();
}

const dataDoEnjoei = (ms) => `${new Date(ms - 3 * 60 * 60 * 1000).toISOString().slice(0, 19)}-03:00`;

async function buscarNovos(alerta, site) {
  const { filtros, desde } = alerta;
  if (site === 'OLX') {
    const { anuncios } = await buscar({ ...filtros, ordem: 'recentes', pagina: 1 });
    return anuncios.filter((ad) => ad.data > desde.OLX);
  }
  return (await buscarNoEnjoei({ ...filtros, ordem: '', desde: dataDoEnjoei(desde.Enjoei) })).anuncios;
}

function sitesDe(f) {
  const nenhum = !f.siteOlx && !f.siteEnjoei;
  const enjoei = (f.siteEnjoei || nenhum) && !foraDoEnjoei(f);
  return [(f.siteOlx || nenhum || !enjoei) && 'OLX', enjoei && 'Enjoei'].filter(Boolean);
}

// Confere cada busca salva e devolve [{ alerta, novos }] das que têm novidade.
export async function conferirAlertas({ pausa = PAUSA } = {}) {
  const novidades = [];
  let { olxAte = 0 } = await chrome.storage.local.get('olxAte');
  for (const { id } of await ler()) {
    const alerta = (await ler()).find((a) => a.id === id);
    if (!alerta) continue; // removido enquanto conferia
    const achados = [];
    const erros = [];
    for (const site of sitesDe(alerta.filtros)) {
      if (site === 'OLX' && Date.now() < olxAte) {
        erros.push('O OLX recusou uma consulta. Tento de novo depois de um dia.');
        continue;
      }
      const inicio = Date.now();
      try {
        achados.push(...await buscarNovos(alerta, site));
        alerta.desde[site] = inicio;
      } catch (e) {
        if (site === 'OLX' && e.message === 'BLOQUEIO') {
          olxAte = Date.now() + DESCANSO;
          await chrome.storage.local.set({ olxAte });
        }
        erros.push(`Não consegui conferir o ${site}.`);
      }
      await new Promise((r) => setTimeout(r, pausa));
    }
    for (const ad of achados) ad.laudo = analisar(ad.titulo);
    const servem = filtrarFicha(
      filtrar(achados, { ...alerta.filtros, periodo: '', semVistos: '', ordem: 'menor' }),
      new Map(alerta.escolhas.map(([grupo, valores]) => [grupo, new Set(valores)])),
    );
    const novos = servem.filter((ad) => !alerta.avisados.includes(ad.id));
    alerta.avisados = [...alerta.avisados, ...novos.map((ad) => ad.id)].slice(-300);
    alerta.conferido = Date.now();
    alerta.erro = erros.join(' ');
    const atuais = await ler();
    await gravar(atuais.map((a) => (a.id === id ? alerta : a)));
    if (novos.length) novidades.push({ alerta, novos });
  }
  return novidades;
}
