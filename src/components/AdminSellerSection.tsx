import React, { useEffect, useState } from 'react';
import { DashCard, DashGrid } from '../dashboard/DashKit';
import { useAuth } from '../lib/AuthContext';
import { EMPTY_SELLER, readLegalSeller, saveLegalSeller } from '../lib/legalSellerClient';
import type { PublicSeller } from '../content/legal/sellerCopy';

const FIELDS: Array<{ key: keyof PublicSeller; label: string; placeholder: string }> = [
  { key: 'companyName', label: 'Nome da empresa', placeholder: 'Preencher' },
  { key: 'registeredOffice', label: 'Sede registada', placeholder: 'Preencher' },
  { key: 'registrationNumber', label: 'Número de registo', placeholder: 'Preencher' },
  { key: 'governingLaw', label: 'Lei aplicável', placeholder: 'Preencher' },
];

/**
 * Admin → Geral. The four seller fields stay empty until the owner writes them.
 * Saving is disabled until the current row has loaded, so a failed read cannot wipe a name.
 */
export function AdminSellerSection() {
  const { session } = useAuth();
  const [seller, setSeller] = useState<PublicSeller>(EMPTY_SELLER);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let cancel = false;
    readLegalSeller()
      .then((row) => {
        if (cancel) return;
        if (row) {
          setSeller(row);
          setLoaded(true);
        } else {
          setError('Não foi possível ler o vendedor. Atualize a página antes de guardar.');
        }
      })
      .catch(() => {
        if (!cancel) setError('Não foi possível ler o vendedor. Atualize a página antes de guardar.');
      });
    return () => { cancel = true; };
  }, []);

  const onSave = async () => {
    const token = session?.access_token;
    if (!token || !loaded) return;
    setSaving(true);
    setError('');
    setSaved(false);
    try {
      await saveLegalSeller(token, seller);
      setSaved(true);
    } catch (reason) {
      setError(reason instanceof Error && reason.message === 'forbidden'
        ? 'Só um administrador pode guardar estes dados.'
        : 'Não foi possível guardar. Tente outra vez.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="dash mt-4" data-motion="off">
      <DashGrid>
        <DashCard
          span={12}
          title="Vendedor"
          description="Estes espaços ficam vazios até os preencher. Os Termos e a Privacidade só mostram a empresa depois de guardar. A lei aplicável só substitui a frase genérica depois de a preencher."
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {FIELDS.map((field) => (
              <label key={field.key} className="dash-field">
                <span className="dash-field-label">{field.label}</span>
                <input
                  type="text"
                  className="dash-input"
                  maxLength={200}
                  value={seller[field.key]}
                  placeholder={field.placeholder}
                  autoComplete="off"
                  onChange={(event) => {
                    setSaved(false);
                    setSeller((current) => ({ ...current, [field.key]: event.target.value }));
                  }}
                />
              </label>
            ))}
          </div>
          {error ? <p className="text-error mt-3 text-sm font-semibold" role="alert">{error}</p> : null}
          {saved ? <p className="mt-3 text-sm font-semibold text-white">Guardado. Os Termos passam a usar o que escreveu.</p> : null}
          <div className="dash-actions mt-3">
            <button type="button" className="dash-btn dash-btn--ink" disabled={!loaded || saving} onClick={() => void onSave()}>
              {saving ? 'A guardar…' : 'Guardar'}
            </button>
          </div>
        </DashCard>
      </DashGrid>
    </div>
  );
}
