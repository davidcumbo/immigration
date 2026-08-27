/**
 * Deslizar horizontalmente SOBRE o rodapé (BottomNav) para trocar de aba.
 *
 * O gesto vive num sítio só — a barra flutuante do rodapé, em `Navigation.tsx`.
 * As páginas não escutam toques: registam um handler aqui e recebem apenas a
 * direção. Isso mantém a regra "só funciona sobre o rodapé" impossível de
 * violar por engano — nenhuma página tem acesso ao evento de toque original.
 *
 * O registo é deliberadamente um Set global e não um Context: o rodapé é
 * renderizado em `App.tsx`, fora da árvore das páginas, por isso um Provider
 * teria de embrulhar a app inteira só para passar um callback num sentido.
 *
 * O rodapé pergunta `hasFooterSwipeHandlers()` no arranque de cada gesto, em
 * vez de espelhar essa resposta em estado React. É de propósito: o rodapé é
 * montado ao lado da página, não acima dela, por isso um estado espelhado
 * dependeria de uma ordem de efeitos entre irmãos — e um único deslize com
 * esse estado ainda desatualizado é um gesto que "não faz nada". A leitura
 * direta não tem essa janela. Numa página sem abas o gesto não arranca, e o
 * toque comporta-se como antes (scroll vertical e cliques nos ícones).
 */

export type FooterSwipeDirection = 'left' | 'right';

type Handler = (direction: FooterSwipeDirection) => void;

const handlers = new Set<Handler>();

/** Regista um handler para o gesto. Devolve a função de limpeza. */
export function subscribeFooterSwipe(handler: Handler): () => void {
  handlers.add(handler);
  return () => {
    handlers.delete(handler);
  };
}

/** Há alguma página com abas a ouvir o gesto neste momento? */
export function hasFooterSwipeHandlers(): boolean {
  return handlers.size > 0;
}

/** Chamado só pelo rodapé, quando o gesto é confirmado. */
export function emitFooterSwipe(direction: FooterSwipeDirection) {
  handlers.forEach((handler) => handler(direction));
}

/**
 * Índice da aba para onde um deslize aponta, ou `null` quando não há para onde
 * ir (uma aba só, aba desconhecida, ou fim da lista sem `wrap`).
 *
 * Esquerda = seguinte, direita = anterior — o sentido de um carrossel: o dedo
 * empurra o conteúdo para a esquerda, logo o que estava à direita entra.
 */
export function nextTabIndex(
  length: number,
  current: number,
  direction: FooterSwipeDirection,
  wrap: boolean
): number | null {
  if (length < 2) return null;
  if (current < 0 || current >= length) return null;

  const next = current + (direction === 'left' ? 1 : -1);
  if (next >= 0 && next < length) return next;
  return wrap ? (next + length) % length : null;
}
