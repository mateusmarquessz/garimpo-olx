// Recebe o pedido da página, busca no OLX e devolve a lista de anúncios.
import { buscar } from './olx.js';

const SITE = 'https://mateusmarquessz.github.io/garimpo-olx/';

chrome.action.onClicked.addListener(() => chrome.tabs.create({ url: SITE }));

chrome.runtime.onMessage.addListener((mensagem, remetente, responder) => {
  if (mensagem?.tipo !== 'buscar' || !remetente.url?.startsWith(SITE)) return false;
  buscar(mensagem.filtros).then(
    (resultado) => responder({ resultado }),
    (erro) => responder({ erro: erro.message }),
  );
  return true; // a resposta chega depois
});
