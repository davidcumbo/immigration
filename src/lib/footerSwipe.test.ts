import { describe, expect, it, vi } from 'vitest';
import {
  emitFooterSwipe,
  hasFooterSwipeHandlers,
  nextTabIndex,
  subscribeFooterSwipe,
} from './footerSwipe';

describe('nextTabIndex', () => {
  it('esquerda avança, direita recua', () => {
    expect(nextTabIndex(3, 1, 'left', false)).toBe(2);
    expect(nextTabIndex(3, 1, 'right', false)).toBe(0);
  });

  it('com wrap, as duas pontas ligam-se — nenhum deslize fica sem resposta', () => {
    expect(nextTabIndex(3, 2, 'left', true)).toBe(0);
    expect(nextTabIndex(3, 0, 'right', true)).toBe(2);
  });

  it('sem wrap, as pontas param', () => {
    expect(nextTabIndex(3, 2, 'left', false)).toBeNull();
    expect(nextTabIndex(3, 0, 'right', false)).toBeNull();
  });

  it('com duas abas o gesto é um alternador em qualquer direção', () => {
    expect(nextTabIndex(2, 0, 'left', true)).toBe(1);
    expect(nextTabIndex(2, 0, 'right', true)).toBe(1);
    expect(nextTabIndex(2, 1, 'left', true)).toBe(0);
    expect(nextTabIndex(2, 1, 'right', true)).toBe(0);
  });

  it('não faz nada sem abas suficientes ou com aba desconhecida', () => {
    expect(nextTabIndex(1, 0, 'left', true)).toBeNull();
    expect(nextTabIndex(0, 0, 'left', true)).toBeNull();
    // tabs.indexOf devolve -1 quando a aba ativa não está na lista
    expect(nextTabIndex(3, -1, 'left', true)).toBeNull();
    expect(nextTabIndex(3, 5, 'left', true)).toBeNull();
  });
});

describe('registo de handlers', () => {
  it('entrega a direção a quem está registado e para depois de limpar', () => {
    const handler = vi.fn();
    const unsubscribe = subscribeFooterSwipe(handler);

    emitFooterSwipe('left');
    expect(handler).toHaveBeenCalledWith('left');

    unsubscribe();
    emitFooterSwipe('right');
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('hasFooterSwipeHandlers reflete o registo em tempo real — é isto que o rodapé lê no toque', () => {
    // Sem página com abas montada, o rodapé não arma o gesto.
    expect(hasFooterSwipeHandlers()).toBe(false);

    const unsubscribe = subscribeFooterSwipe(vi.fn());
    expect(hasFooterSwipeHandlers()).toBe(true);

    unsubscribe();
    expect(hasFooterSwipeHandlers()).toBe(false);
  });
});
