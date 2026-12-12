-- ============================================================================
-- Les scénarios gardés : une liste d'actions qu'une personne a montée face à
-- un pic prévu, et qu'elle veut retrouver.
-- Migration 080 : app.forecast_scenario
-- ============================================================================
--
-- En mode Scenario, la page Network laisse monter un scénario pour un site :
-- des actions de la liste du projet, posées sur la prévision d'une mesure. Le
-- serveur les compte (migrations 070, 074 à 076). Jusqu'ici le scénario
-- n'existait que dans la page : la quitter l'effaçait, et une collègue ne
-- pouvait pas le rouvrir.
--
-- Cette table garde ce que la personne a choisi, et rien de ce que le serveur
-- a compté. Un scénario gardé est une liste d'actions, pas un résultat : la
-- prévision change d'une heure à l'autre, et des chiffres gardés ici seraient
-- lus plus tard comme s'ils tenaient encore. Rouvrir un scénario le fait
-- recompter sur la prévision du moment.
--
-- Ce n'est pas une décision (migration 077) : rien n'a été retenu, personne
-- ne dit « on fait ça ». Les deux restent dans deux tables.
--
-- Une ligne par scénario gardé :
--
--   unit_instance_id, unit_name   l'unité du jumeau, et son nom ce jour-là ;
--   metric, metric_label          la mesure dont la prévision porte le
--                                 scénario : sa clé, et son nom ce jour-là ;
--   action_keys                   les types d'action, par leur clé, dans
--                                 l'ordre où la personne les a ajoutés ;
--   actions                       les mêmes avec leur nom ce jour-là, pour que
--                                 la ligne reste lisible si un type d'action
--                                 change de nom ou disparaît ;
--   kept_by, kept_at              qui l'a gardé, et quand.
--
-- Un même ensemble d'actions n'est gardé qu'une fois pour une unité et une
-- mesure : un index unique refuse le doublon. Rien n'est modifié après
-- l'insertion ; un scénario dont on ne veut plus se supprime. Données
-- agrégées seulement : la table ne nomme aucun patient.

CREATE TABLE IF NOT EXISTS app.forecast_scenario (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES app.project(id) ON DELETE CASCADE,

    unit_instance_id UUID NOT NULL,
    unit_name TEXT NOT NULL,
    metric TEXT NOT NULL,
    metric_label TEXT NOT NULL,

    action_keys TEXT[] NOT NULL CHECK (cardinality(action_keys) > 0),
    actions JSONB NOT NULL,

    kept_by UUID NULL REFERENCES app.users(id) ON DELETE SET NULL,
    kept_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS forecast_scenario_unit_recent
    ON app.forecast_scenario (project_id, unit_instance_id, metric, kept_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS forecast_scenario_once
    ON app.forecast_scenario (project_id, unit_instance_id, metric, action_keys);
