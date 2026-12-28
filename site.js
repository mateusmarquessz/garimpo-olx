import { montarUrl } from './extensao/olx.js';

const form = document.querySelector('#busca');
const recentes = document.querySelector('#recentes');
const CHAVE = 'garimpo-recentes';

for (const uf of 'AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO'.split(' ')) {
  form.estado.add(new Option(uf, uf.toLowerCase()));
}

function lerRecentes() {
  try {
    const salvas = JSON.parse(localStorage.getItem(CHAVE));
    return Array.isArray(salvas) ? salvas.filter((b) => b && typeof b.termo === 'string') : [];
  } catch {
    return [];
  }
}

function resumo(busca) {
  const nome = (campo) => [...form[campo].options].find((o) => o.value === busca[campo])?.text;
  const preco = [busca.precoMin && `de R$ ${busca.precoMin}`, busca.precoMax && `até R$ ${busca.precoMax}`];
  return [nome('categoria'), nome('estado'), ...preco, nome('beneficio'), nome('ordem')].filter(Boolean).join(', ');
}

function mostrarRecentes() {
  const buscas = lerRecentes();
  recentes.hidden = !buscas.length;
  recentes.querySelector('ul').replaceChildren(...buscas.map((busca) => {
    const item = document.createElement('li');
    const link = document.createElement('a');
    const detalhe = document.createElement('span');
    Object.assign(link, { href: montarUrl(busca), target: '_blank', rel: 'noopener' });
    detalhe.textContent = ` (${resumo(busca)})`;
    link.append(busca.termo, detalhe);
    item.append(link);
    return item;
  }));
}

form.addEventListener('submit', (evento) => {
  evento.preventDefault();
  const busca = Object.fromEntries(new FormData(form));
  busca.termo = busca.termo.trim();
  if (!busca.termo) return;
  const endereco = montarUrl(busca);
  window.open(endereco, '_blank', 'noopener');
  const outras = lerRecentes().filter((b) => montarUrl(b) !== endereco);
  localStorage.setItem(CHAVE, JSON.stringify([busca, ...outras].slice(0, 10)));
  mostrarRecentes();
});

document.querySelector('#limpar').addEventListener('click', () => {
  localStorage.removeItem(CHAVE);
  mostrarRecentes();
});

mostrarRecentes();
