-- ============================================================================
-- Une action occupe du personnel, et un plan se place dans le temps.
-- Migration 085 : app.action_type (uses, stated), app.forecast_decision
--                 (starts_at, ends_at)
-- ============================================================================
--
-- Jusqu'ici une action avait un délai et une taille, et rien d'autre : on ne
-- pouvait dire ni quel personnel elle occupe, ni si ses chiffres viennent de
-- l'établissement ou d'un exemple. Et une décision valait « dès que prêt ».
--
-- app.action_type
--   uses     le personnel que l'action occupe tant qu'elle est en place : une
--            liste de { supply, amount }, où `supply` nomme une formule du
--            projet tenue contre les effectifs d'un hôpital (migration 082).
--            Vide : l'établissement n'a rien dit, et l'écran le dit aussi.
--   stated   d'où viennent le délai, la taille et le personnel déclarés :
--            'example' (à remplacer), 'establishment' (donnés par
--            l'établissement), ou vide quand personne ne l'a dit. Aucune valeur
--            par défaut : un chiffre ne devient pas vrai parce qu'il est rangé.
--
-- app.forecast_decision
--   starts_at, ends_at   quand la personne a placé l'action. Vide : dès qu'elle
--                        est prête, et jusqu'à la fin de la prévision. Les
--                        décisions déjà notées gardent ce sens.
--
-- Aucune ligne n'est ajoutée ni changée ici : les exemples sont saisis dans le
-- Studio, jamais écrits dans une migration.

ALTER TABLE app.action_type
    ADD COLUMN IF NOT EXISTS uses   JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS stated TEXT  NULL;

ALTER TABLE app.action_type DROP CONSTRAINT IF EXISTS action_type_stated_check;
ALTER TABLE app.action_type
    ADD CONSTRAINT action_type_stated_check CHECK (stated IS NULL OR stated IN ('example', 'establishment'));

ALTER TABLE app.forecast_decision
    ADD COLUMN IF NOT EXISTS starts_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS ends_at   TIMESTAMPTZ NULL;

ALTER TABLE app.forecast_decision DROP CONSTRAINT IF EXISTS forecast_decision_window_check;
ALTER TABLE app.forecast_decision
    ADD CONSTRAINT forecast_decision_window_check CHECK (ends_at IS NULL OR (starts_at IS NOT NULL AND ends_at > starts_at));
