-- ============================================================================
-- Les vues gardées de la page Analysis : une question qu'une personne a posée
-- sur une série, et qu'elle veut retrouver.
-- Migration 089 : app.analysis_view
-- ============================================================================
--
-- La page Analysis gardait ses vues sur un tableau de bord (migration 087).
-- La page des tableaux est retirée : personne ne s'en servait depuis
-- septembre, et une vue gardée ailleurs que là où on la regarde se perd. Une
-- vue se garde maintenant dans Analysis, et se rouvre dans Analysis.
--
-- La règle de 050 tient : aucune valeur n'est gardée. La ligne garde la
-- question (la série, les sites, la période, le pas), et la page la repose au
-- serveur à l'ouverture. « Les 7 derniers jours » avance donc avec le temps.
--
-- Une ligne par vue gardée :
--
--   name                 le nom que la personne lui a donné, unique dans le
--                        projet, sans égard aux majuscules ;
--   series_key           la série gardée, par exemple une mesure du jumeau
--                        (twin:occupancy) ;
--   question             { step, agg, period, sites, focus, shift, rank } ;
--   kept_by, kept_at     qui l'a gardée, et quand.
--
-- Une vue appartient au projet : une collègue la rouvre. Rien n'est modifié
-- après l'insertion ; une vue dont on ne veut plus se supprime. Données
-- agrégées seulement : une vue nomme des sites, jamais des personnes.
--
-- Les tables app.dashboard et app.dashboard_card (050, 053, 087) ne sont plus
-- lues par aucun service. Elles sont laissées telles quelles : ce qu'elles
-- contiennent n'est pas effacé.

CREATE TABLE IF NOT EXISTS app.analysis_view (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES app.project(id) ON DELETE CASCADE,

    name TEXT NOT NULL CHECK (length(btrim(name)) > 0),
    series_key TEXT NOT NULL,
    question JSONB NOT NULL,

    kept_by UUID NULL REFERENCES app.users(id) ON DELETE SET NULL,
    kept_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS analysis_view_name_unique
    ON app.analysis_view (project_id, lower(name));

CREATE INDEX IF NOT EXISTS analysis_view_recent
    ON app.analysis_view (project_id, kept_at DESC);
