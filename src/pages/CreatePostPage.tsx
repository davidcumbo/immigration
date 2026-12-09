import React from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { CreatePostModal } from '../components/CreatePostModal';
import { useAuth } from '../lib/AuthContext';
import { useGoBack } from '../hooks/useGoBack';

/**
 * Full-page Notes-style publication editor (`/compose`).
 * Not a modal — platform chrome is hidden for this route in App.tsx.
 */
export function CreatePostPage() {
  const { session, profile } = useAuth();
  const navigate = useNavigate();
  const goBack = useGoBack('/');
  const [searchParams] = useSearchParams();
  const editPostId = searchParams.get('edit');
  const refArticle = searchParams.get('refArticle');

  if (!session) return <Navigate to="/auth" replace />;

  return (
    <CreatePostModal
      session={session}
      avatarUrl={profile?.avatar_url}
      editPostId={editPostId}
      initialReferencedArticleId={refArticle}
      onClose={() => {
        // Prefer history back; fall back to Home when this was a cold open.
        if (window.history.length > 1) goBack();
        else navigate('/', { replace: true });
      }}
    />
  );
}
