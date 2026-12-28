import { ajustarAlarme, conferirAlertas } from './alertas.js';

const abrir = (parametros = '') => chrome.tabs.create({ url: `index.html${parametros}` });
chrome.action.onClicked.addListener(() => abrir());
// Depois de instalar ou atualizar, a página já abre sozinha.
chrome.runtime.onInstalled.addListener(({ reason }) => {
  ajustarAlarme();
  if (reason === 'install' || reason === 'update') abrir();
});
chrome.runtime.onStartup.addListener(ajustarAlarme);

const reais = (valor) => (valor === null ? 'Sem preço' : `R$ ${valor.toLocaleString('pt-BR')}`);
let conferindo = null;

function conferir() {
  conferindo ??= conferirAlertas().then((novidades) => {
    for (const { alerta, novos } of novidades) {
      chrome.notifications.create(`alerta-${alerta.id}`, {
        type: 'basic',
        iconUrl: 'icone.png',
        title: novos.length === 1 ? `Anúncio novo: ${alerta.nome}` : `${novos.length} anúncios novos: ${alerta.nome}`,
        message: novos.slice(0, 3).map((ad) => `${reais(ad.preco)} ${ad.titulo}`).join('\n'),
      });
    }
    return novidades.reduce((soma, { novos }) => soma + novos.length, 0);
  }).finally(() => { conferindo = null; });
  return conferindo;
}

chrome.alarms.onAlarm.addListener(({ name }) => { if (name === 'conferir') return conferir().catch(() => {}); });
chrome.notifications.onClicked.addListener((id) => {
  chrome.notifications.clear(id);
  abrir(`?alerta=${id.replace('alerta-', '')}`);
});
chrome.runtime.onMessage.addListener((mensagem, _, responder) => {
  if (mensagem !== 'conferir') return false;
  conferir().then((novos) => responder({ novos }), () => responder({ erro: true }));
  return true; // a resposta vem depois
});
