-- ============================================================================
-- Une règle d'alerte peut comparer un site à sa propre habitude.
-- Migration 088 : app.twin_alert_rule.usual_*, app.twin_alert.usual_*
-- ============================================================================
--
-- Un seuil fixe dit la même chose à tout le monde. Une urgence qui vit à 200 %
-- le dépasse tous les jours, et son alerte ne s'éteint jamais ; une urgence qui
-- passe de 75 % à 225 % en une nuit se perd dans la même liste. Une règle peut
-- maintenant demander autre chose : est-ce inhabituel ici, à cette heure ?
--
-- Le calcul est un test d'hypothèse. Pour chaque relevé, la moyenne et
-- l'écart-type du même site à la même heure sur les 28 jours d'avant, puis
-- l'écart du relevé en écarts-types. Les limites ne viennent pas de la loi
-- normale : ce sont les quantiles des écarts réellement observés, au niveau de
-- confiance que la personne écrit (backend/src/services/usual.ts).
--
-- Sur la règle, les trois colonnes sont vides ensemble (la règle compare à un
-- chiffre fixe, comme toutes jusqu'ici) ou remplies ensemble :
--
--   usual_confidence   le niveau de confiance, de 90 à 99,9. Jamais 100 : rien
--                      ne serait plus inhabituel, aucune alerte ne s'ouvrirait.
--   usual_side         trop haut, trop bas, ou les deux.
--   usual_readings     combien de relevés de suite, hors des limites pour
--                      ouvrir l'alerte, revenus près de l'habitude pour la
--                      fermer.
--
-- Le seuil de la règle reste : il colore la carte, et le côté que la règle
-- craint ne compte que passé ce chiffre. Une telle règle ne regarde pas les
-- prévisions : ce sera une autre étape.
--
-- Sur l'alerte, ce que l'écran montre à côté de la valeur :
--
--   usual_value   le niveau habituel du site à cette heure ; vide pour une
--                 alerte d'une règle à chiffre fixe.
--   usual_z       l'écart, en écarts-types.
--   calm          l'écart est du côté que la règle ne craint pas : un site plus
--                 calme que d'habitude. Ce n'est pas un incident, et aucun
--                 signal n'en part.

ALTER TABLE app.twin_alert_rule
    ADD COLUMN IF NOT EXISTS usual_confidence NUMERIC(5, 2) NULL,
    ADD COLUMN IF NOT EXISTS usual_side       TEXT          NULL,
    ADD COLUMN IF NOT EXISTS usual_readings   INTEGER       NULL;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'twin_alert_rule_usual_whole') THEN
        ALTER TABLE app.twin_alert_rule
            ADD CONSTRAINT twin_alert_rule_usual_whole
            CHECK (
                (usual_confidence IS NULL AND usual_side IS NULL AND usual_readings IS NULL)
                OR (usual_confidence IS NOT NULL AND usual_side IS NOT NULL AND usual_readings IS NOT NULL
                    AND usual_confidence BETWEEN 90 AND 99.9
                    AND usual_side IN ('high', 'low', 'both')
                    AND usual_readings BETWEEN 1 AND 6
                    AND as_measured AND ahead_hours IS NULL)
            );
    END IF;
END $$;

ALTER TABLE app.twin_alert
    ADD COLUMN IF NOT EXISTS usual_value DOUBLE PRECISION NULL,
    ADD COLUMN IF NOT EXISTS usual_z     DOUBLE PRECISION NULL,
    ADD COLUMN IF NOT EXISTS calm        BOOLEAN          NOT NULL DEFAULT FALSE;
