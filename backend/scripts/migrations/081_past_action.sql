-- ============================================================================
-- Les actions passées : ce qu'un établissement a réellement fait, et quand.
-- Migration 081 : app.past_action
-- ============================================================================
--
-- Un type d'action (migration 070) dit ce qu'un établissement peut faire, et
-- la taille qu'on lui prête est déclarée : elle est supposée. Une décision sur
-- une prévision (migration 077) dit ce qu'une personne a retenu ; rien ne dit
-- que cela a été fait. Il manquait le fait lui-même : « on a ouvert les
-- civières de débordement mardi à 14 h ». C'est ce que cette table garde, et
-- c'est ce qui permet de mesurer ce qu'une action a donné.
--
-- Une ligne par action faite :
--
--   unit_instance_id, unit_name   l'unité du jumeau, et son nom ce jour-là ;
--   action_key, action_name       le type d'action, et son nom ce jour-là ;
--   started_at, ended_at          quand elle a commencé à s'appliquer, et
--                                 quand elle a cessé ; sans fin, on ne sait
--                                 pas, et rien n'est supposé ;
--   note                          ce que la personne a voulu préciser : d'où
--                                 elle tient l'information, par exemple ;
--   estimates                     l'effet estimé par le programme, par mesure :
--                                 la clé est celle de la mesure. Vide tant que
--                                 rien n'a été estimé. C'est un résultat de
--                                 calcul : il se refait, et remplace le
--                                 précédent ;
--   recorded_by, recorded_at      qui l'a notée, et quand.
--
-- L'estimation n'est pas une mesure. Le modèle refait la prévision avec ce qui
-- était connu juste avant l'action ; l'écart entre ce qui a été mesuré et cette
-- prévision, moins le même écart dans des unités comparables qui n'ont rien
-- noté, est attribué à l'action. Ce que ces unités ont bougé sans rien faire
-- donne la marge (backend/src/services/past-effect.ts).
--
-- Une action notée par erreur se supprime ; elle ne se modifie pas. Une même
-- action n'est notée qu'une fois pour une unité et un début : un index unique
-- refuse le doublon. Données agrégées seulement : la table parle d'une unité,
-- jamais d'un patient ni d'un employé.

CREATE TABLE IF NOT EXISTS app.past_action (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES app.project(id) ON DELETE CASCADE,

    unit_instance_id UUID NOT NULL,
    unit_name TEXT NOT NULL,
    action_key TEXT NOT NULL,
    action_name TEXT NOT NULL,

    started_at TIMESTAMPTZ NOT NULL,
    ended_at TIMESTAMPTZ NULL CHECK (ended_at IS NULL OR ended_at > started_at),
    note TEXT NULL,

    estimates JSONB NOT NULL DEFAULT '{}'::jsonb,

    recorded_by UUID NULL REFERENCES app.users(id) ON DELETE SET NULL,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS past_action_unit_recent
    ON app.past_action (project_id, unit_instance_id, started_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS past_action_once
    ON app.past_action (project_id, unit_instance_id, action_key, started_at);
