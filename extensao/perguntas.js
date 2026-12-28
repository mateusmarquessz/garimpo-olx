// Monta uma mensagem para o vendedor, pulando o que o anúncio já respondeu.
import { tipoPeloTitulo } from './enjoei.js';

const POR_TIPO = {
  'placas-de-video': [
    [/miner/, 'Ela já foi usada em mineração?'],
    [/reparad|consertad|reball/, 'Já foi aberta ou passou por conserto?'],
    [null, 'Pode mandar um vídeo dela rodando um jogo ou teste, mostrando a temperatura?'],
  ],
  processadores: [
    [/pino/, 'Os pinos estão todos certos? Pode mandar uma foto deles?'],
    [null, 'Pode mandar uma foto dele funcionando, com a BIOS ou o CPU-Z na tela?'],
  ],
  'memoria-ram': [
    [/mhz/, 'Qual é a frequência?'],
    [null, 'Passou no teste de memória? Pode mandar um print?'],
  ],
  armazenamento: [[null, 'Pode mandar um print do CrystalDiskInfo, mostrando a saúde e as horas de uso?']],
  notebooks: [
    [/bateria/, 'Quanto tempo a bateria está durando?'],
    [null, 'Tela, teclado e todas as entradas estão funcionando?'],
  ],
  monitores: [[/pixel|mancha/, 'Tem pixel queimado, mancha ou risco na tela?']],
  'computadores-e-desktops': [[null, 'Pode mandar a marca e o modelo da fonte, da placa-mãe e das memórias?']],
};
const GERAIS = [
  [/garantia|nota fiscal/, 'Tem nota fiscal ou garantia?'],
  [/motivo|upgrade/, 'Por que está vendendo?'],
];

export function montarPerguntas(ad) {
  const texto = `${ad.titulo} ${ad.descricao ?? ''}`.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const daPeca = POR_TIPO[tipoPeloTitulo(ad.titulo)?.categoria] ?? [[null, 'Pode mandar um vídeo dele funcionando?']];
  const lista = [...daPeca, ...GERAIS].filter(([jaDito]) => !jaDito?.test(texto)).map(([, pergunta]) => pergunta);
  const aviso = ad.laudo?.achados.defeito[0] ?? ad.laudo?.achados.atencao[0];
  if (aviso) lista.unshift(`No anúncio está escrito "${aviso.trecho.replace(/^\.+|\.+$/g, '')}". Pode me explicar melhor?`);
  return `Oi, tudo bem? Tenho interesse no anúncio "${ad.titulo}". Ainda está disponível?\n\n${lista.map((p) => `- ${p}`).join('\n')}\n\nObrigado!`;
}
