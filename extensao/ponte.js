// Roda dentro da página do Garimpo e leva os pedidos dela até a extensão.
document.documentElement.dataset.garimpo = chrome.runtime.getManifest().version;

window.addEventListener('message', async (evento) => {
  const pedido = evento.data;
  if (evento.source !== window || pedido?.garimpo !== 'pedido') return;
  let resposta;
  try {
    resposta = await chrome.runtime.sendMessage({ tipo: 'buscar', filtros: pedido.filtros });
  } catch {
    resposta = { erro: 'RECARREGAR' }; // a extensão foi atualizada com a página aberta
  }
  window.postMessage({ garimpo: 'resposta', id: pedido.id, ...resposta }, location.origin);
});
