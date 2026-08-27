import { useEffect, useRef } from 'react';
import { nextTabIndex, subscribeFooterSwipe, type FooterSwipeDirection } from '../lib/footerSwipe';

/**
 * Liga as abas de uma página ao gesto de deslizar sobre o rodapé.
 *
 * Uso (Feed.tsx é a referência):
 *
 *   const FEED_MODES = ['text', 'video'] as const;
 *   useFooterSwipeTabs(FEED_MODES, feedMode, setFeedMode);
 *
 * Deslizar para a esquerda avança para a aba seguinte, para a direita recua —
 * a mesma direção de um carrossel. Com `wrap` (por omissão) a lista é circular,
 * por isso QUALQUER deslize muda de aba: com duas abas o gesto é simplesmente
 * um alternador, e o utilizador nunca desliza sem obter resposta.
 *
 * `tabs` pode ser um literal novo a cada render — só é lido dentro do handler,
 * nunca entra nas dependências do efeito, portanto a subscrição é feita uma
 * única vez por montagem.
 */
export function useFooterSwipeTabs<T extends string>(
  tabs: readonly T[],
  active: T,
  onChange: (tab: T) => void,
  options: { wrap?: boolean; enabled?: boolean } = {}
) {
  const { wrap = true, enabled = true } = options;

  // O handler é registado uma vez, mas tem de ver sempre a aba ativa e o
  // callback mais recentes — daí a ref, em vez de re-subscrever a cada troca.
  const latest = useRef({ tabs, active, onChange, wrap });
  latest.current = { tabs, active, onChange, wrap };

  useEffect(() => {
    if (!enabled) return;

    const handleSwipe = (direction: FooterSwipeDirection) => {
      const { tabs, active, onChange, wrap } = latest.current;
      const next = nextTabIndex(tabs.length, tabs.indexOf(active), direction, wrap);
      if (next === null) return;
      onChange(tabs[next]);
    };

    return subscribeFooterSwipe(handleSwipe);
  }, [enabled]);
}
