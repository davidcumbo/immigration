/**
 * What the phone needs from inside the router (src/socialMain.tsx mounts it in the native build
 * only): the paths the OS asks the app to open become navigations, and a version the Worker no
 * longer serves becomes the one screen the member can act on.
 */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { onOpenPath, onUpdateRequired, type AppUpdateRequired } from '../../lib/nativeBridge';
import { UpdateRequired } from './UpdateRequired';

export function NativeShell() {
  const navigate = useNavigate();
  const [update, setUpdate] = useState<AppUpdateRequired | null>(null);

  useEffect(() => onOpenPath((path) => navigate(path)), [navigate]);
  useEffect(() => onUpdateRequired(setUpdate), []);

  return update ? <UpdateRequired info={update} /> : null;
}
