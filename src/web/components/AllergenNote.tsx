import { useEffect, useState } from 'preact/hooks';
import { allergyLabel, matchesAllergens, mayContainAllergens, parseAllergies } from '../../shared/clinical';
import { localDb } from '../db/local';

/** Alergias del perfil guardado en el teléfono. */
export function useAllergies(): string[] {
  const [allergies, setAllergies] = useState<string[]>([]);
  useEffect(() => {
    let off = false;
    void localDb
      .table('profile')
      .get('profile')
      .then((row) => {
        if (!off && row) setAllergies(parseAllergies(row.allergies));
      })
      .catch(() => undefined);
    return () => {
      off = true;
    };
  }, []);
  return allergies;
}

/** Aviso por nombre del alimento. Es una ayuda, no una garantía: siempre pide revisar los ingredientes. */
export function AllergenNote({
  name,
  also,
  allergies,
}: {
  name: string;
  /** Otro nombre del mismo alimento (el del catálogo). */
  also?: string | null;
  allergies: readonly string[];
}) {
  const text = also ? `${name} ${also}` : name;
  const sure = matchesAllergens(text, allergies);
  const maybe = mayContainAllergens(text, allergies);
  if (!sure.length && !maybe.length) return null;
  const list = (ids: readonly string[]) => ids.map((x) => allergyLabel(x).toLowerCase()).join(', ');
  return (
    <p class="alert">
      {[sure.length > 0 && `Contiene ${list(sure)}`, maybe.length > 0 && `Puede contener ${list(maybe)}`]
        .filter(Boolean)
        .join('. ')}
      . Es una de tus alergias: revisa los ingredientes.
    </p>
  );
}
