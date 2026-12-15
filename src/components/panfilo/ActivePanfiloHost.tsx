import React, { Suspense, lazy, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../lib/AuthContext';
import {
  clearPanfiloRequestedView,
  expandPanfiloJourneyChat,
  isJourneyPanfiloPath,
  minimizePanfiloJourneyChat,
  panfiloJourneyShowsStage,
  usePanfiloChatState,
} from '../../lib/activePanfiloChat';
import { useJourneyPanfiloTurn } from '../../lib/journeyPanfiloTurnFacade';
import { loadPanfiloKeepAlive } from './loadPanfiloKeepAlive';
import { PanfiloMini } from './PanfiloMini';

const PanfiloJourneyKeepAlive = lazy(() => loadPanfiloKeepAlive().then((module) => ({ default: module.PanfiloJourneyKeepAlive })));

/**
 * Panfilo.ai on the Painel de Viagem, above every route — full screen on /my-journey while expanded,
 * a floating mini everywhere else (lib/activePanfiloChat.ts). The keep-alive chunk holds the turn.
 */
export function ActivePanfiloHost() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const { chat, expanded, requestedView } = usePanfiloChatState();
  const discoveryTurn = useJourneyPanfiloTurn();

  useEffect(() => {
    clearPanfiloRequestedView();
  }, [location.pathname]);

  // Leaving /my-journey while full screen minimises — the call pattern (CallRuntime).
  useEffect(() => {
    if (!chat || isJourneyPanfiloPath(location.pathname)) return;
    if (panfiloJourneyShowsStage(location.pathname, { chat, expanded, requestedView })) return;
    if (requestedView === 'mini') return;
    if (expanded) minimizePanfiloJourneyChat();
  }, [chat, expanded, requestedView, location.pathname]);

  if (!chat || !user || chat.userId !== user.id) return null;

  const showStage = panfiloJourneyShowsStage(location.pathname);
  const showMini = !showStage;

  /** Full-screen journey stage — used from the mini card's Maximize, not the avatar tap. */
  const openFull = () => {
    expandPanfiloJourneyChat();
    const target = '/my-journey' + (location.search || '');
    if (!isJourneyPanfiloPath(location.pathname)) navigate(target);
  };

  return (
    <>
      <Suspense fallback={null}>
        <PanfiloJourneyKeepAlive />
      </Suspense>
      {showMini && (
        <PanfiloMini
          busy={discoveryTurn.sending || discoveryTurn.awaitingFirstToken}
          onOpenFull={openFull}
        />
      )}
    </>
  );
}