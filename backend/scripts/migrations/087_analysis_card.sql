-- ============================================================================
-- Une analyse se garde sur un tableau de bord.
-- Migration 087 : app.dashboard_card (kind 'analysis', source_kind 'series')
-- ============================================================================
--
-- La page Analysis compare des sites sur une série gardée : dans le temps,
-- contre la période d'avant, par heure du jour, en classement. Ce qu'on y voit
-- doit pouvoir rester sur un tableau.
--
-- La règle de 050 tient : une carte ne garde aucune valeur. Celle-ci garde la
-- question (config.analysis : la série, les sites, la période, le pas, la vue)
-- et la page la repose au serveur à chaque ouverture. Une période « les 7
-- derniers jours » avance donc avec le temps.
--
--   kind = 'analysis'        une vue de la page Analysis ;
--   source_kind = 'series'   source_id est la clé d'une série gardée, par
--                            exemple une mesure du jumeau.
--
-- Les contraintes sont retrouvées par ce qu'elles contrôlent plutôt que par
-- leur nom, comme en 053.
-- ============================================================================

DO $$
DECLARE c RECORD;
BEGIN
    FOR c IN
        SELECT con.conname
          FROM pg_constraint con
         WHERE con.conrelid = 'app.dashboard_card'::regclass
           AND con.contype = 'c'
           AND pg_get_constraintdef(con.oid) LIKE '%kind%'
    LOOP
        EXECUTE format('ALTER TABLE app.dashboard_card DROP CONSTRAINT %I', c.conname);
    END LOOP;
END
$$;

ALTER TABLE app.dashboard_card
    ADD CONSTRAINT dashboard_card_kind_check
    CHECK (kind IN ('line', 'bar', 'number', 'table', 'map', 'series', 'compare', 'analysis'));

ALTER TABLE app.dashboard_card
    ADD CONSTRAINT dashboard_card_source_kind_check
    CHECK (source_kind IN ('dataset', 'twin', 'ontology', 'simulation', 'model', 'series'));
