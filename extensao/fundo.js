const abrir = () => chrome.tabs.create({ url: 'index.html' });
chrome.action.onClicked.addListener(abrir);
// Depois de instalar ou atualizar, a página já abre sozinha.
chrome.runtime.onInstalled.addListener(({ reason }) => { if (reason === 'install' || reason === 'update') abrir(); });
