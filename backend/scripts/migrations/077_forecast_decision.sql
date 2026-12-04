-- ============================================================================
-- Les décisions prises sur une prévision : ce qu'une personne a retenu avant un
-- pic prévu, et ce qu'elle en attendait.
-- Migration 077 : app.forecast_decision
-- ============================================================================
--
-- La page Network montre, pour un site, ce qu'un modèle prévoit d'une mesure
-- (migrations 074 et 075), ce que l'établissement peut encore faire avant le
-- pic (migrations 070 et 076), et ce que chaque action y changerait, par un
-- compte du programme. Il manquait le dernier geste : dire « on fait ça », et
-- garder ce qu'on en attendait pour le poser plus tard à côté de ce qui a été
-- mesuré.
--
-- Ce n'est pas une ligne de app.decision (migration 061). Celle-là garde une
-- option que le moteur a testée par un run, avec les chiffres de ce run. Ici
-- rien n'a été simulé : l'action a été comptée sur une prévision, à un instant.
-- Les deux ne disent pas la même chose, et restent dans deux tables pour qu'on
-- ne lise jamais l'une pour l'autre.
--
-- Une ligne par décision :
--
--   unit_instance_id, unit_name   l'unité du jumeau, et son nom ce jour-là ;
--   metric, metric_label,         la mesure prévue : sa clé, son nom et son
--   metric_unit                   unité tels que l'organisation les définissait ;
--   aimed_at, step_seconds        l'instant pour lequel le compte a été fait
--                                 (le pic prévu), et la durée du pas de la
--                                 prévision qui le contient ;
--   model, issued_at              la prévision sur laquelle on a compté : quel
--                                 modèle, faite à quelle heure ;
--   action_key, action_name,      le type d'action retenu, dans les mots de
--   approver, lead_hours          l'établissement, qui peut l'approuver, et son
--                                 délai en heures à ce moment-là ;
--   counted                       ce que le serveur a compté : la prévision
--                                 telle quelle à cet instant avec ce qui en
--                                 découle (`before`), et l'action retenue avec
--                                 sa taille, d'où elle vient, ce qui est
--                                 supposé, la mesure prévue avec elle et ce qui
--                                 en découle avec elle (`option`).
--
-- Les chiffres ne viennent jamais du navigateur. Il nomme l'unité, la mesure,
-- l'instant, l'action et la prévision qu'il avait à l'écran ; le serveur refait
-- le compte et garde ce qu'il trouve. Si le modèle a prévu de nouveau entre
-- temps, la décision est refusée : on n'enregistre pas des chiffres que la
-- personne n'a pas vus.
--
-- La ligne se suffit à elle-même : elle garde les noms, pour rester lisible si
-- l'unité, la mesure ou le type d'action changent ou disparaissent. Rien n'est
-- modifié après l'insertion : une décision qu'on revoit est une nouvelle
-- décision. Rien n'est déclenché dans les systèmes de l'établissement.
-- Données agrégées seulement.
--
-- Une même action n'est enregistrée qu'une fois pour un même instant sur une
-- même prévision : un index unique refuse le doublon d'un double clic ou de
-- deux personnes au même moment. Quand le modèle a prévu de nouveau, les
-- chiffres ne sont plus les mêmes : retenir la même action sur la nouvelle
-- prévision est une nouvelle décision, et elle est acceptée.

CREATE TABLE IF NOT EXISTS app.forecast_decision (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES app.project(id) ON DELETE CASCADE,

    unit_instance_id UUID NOT NULL,
    unit_name TEXT NOT NULL,
    metric TEXT NOT NULL,
    metric_label TEXT NOT NULL,
    metric_unit TEXT NOT NULL,

    aimed_at TIMESTAMPTZ NOT NULL,
    step_seconds INTEGER NOT NULL CHECK (step_seconds > 0),
    model TEXT NOT NULL,
    issued_at TIMESTAMPTZ NOT NULL,

    action_key TEXT NOT NULL,
    action_name TEXT NOT NULL,
    approver TEXT NOT NULL DEFAULT '',
    lead_hours INTEGER NOT NULL CHECK (lead_hours >= 0),

    counted JSONB NOT NULL,
    note TEXT NULL,

    decided_by UUID NULL REFERENCES app.users(id) ON DELETE SET NULL,
    decided_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS forecast_decision_unit_recent
    ON app.forecast_decision (project_id, unit_instance_id, decided_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS forecast_decision_once
    ON app.forecast_decision (project_id, unit_instance_id, metric, aimed_at, action_key, issued_at);
