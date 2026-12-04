-- ============================================================================
-- Une alerte levée d'avance : la prévision d'un modèle montré passe le seuil
-- d'une règle, avant que la mesure ne le fasse.
-- Migration 078 : ce qu'une règle regarde, et app.twin_alert_ahead
-- ============================================================================
--
-- Une règle d'alerte (migration 017) compare une mesure à un seuil, et lève une
-- alerte quand la mesure le franchit. C'est trop tard pour ce qui prend des
-- heures à mettre en place : un type d'action déclare son délai (migration
-- 076), et une action qui prend trois heures ne sert à rien une fois le seuil
-- franchi.
--
-- Le projet a par ailleurs des modèles de prévision à l'essai (migrations 074
-- et 075), et une règle fixe dit lesquels peuvent être montrés. Quand un
-- modèle montré prévoit qu'une mesure passera le seuil d'une règle, on peut le
-- dire à une personne avec des heures d'avance. C'est ce que cette migration
-- rend possible.
--
-- Sur la règle, deux colonnes disent ce qu'elle regarde :
--
--   as_measured   elle regarde la mesure, comme toujours. Vrai par défaut : une
--                 règle qui existait continue de faire ce qu'elle faisait ;
--   ahead_hours   elle regarde aussi la prévision d'un modèle montré, et lève
--                 une alerte d'avance quand le passage du seuil est prévu dans
--                 au moins ce nombre d'heures. Vide : elle ne regarde pas
--                 d'avance.
--
-- Une règle regarde au moins l'un des deux : la base le refuse autrement.
--
-- Une alerte levée d'avance n'est pas une ligne de app.twin_alert, et ce n'est
-- pas un détail de rangement. app.twin_alert garde ce qui a été mesuré : c'est
-- elle que comptent la pastille, les anneaux de la carte, les signaux et leurs
-- taux de faux positifs. Une prévision rangée là serait comptée comme une
-- mesure quelque part, tôt ou tard. Dans sa propre table, elle ne peut pas
-- l'être : un écran qui veut la montrer doit la lire exprès, et dire que c'est
-- une prévision.
--
-- Une ligne de app.twin_alert_ahead, c'est une unité et une règle :
--
--   crosses_at, step      le début du premier pas où la valeur probable de la
--                         prévision passe le seuil, et la durée de ce pas ;
--   low, likely, high     ce que le modèle donnait pour ce pas ;
--   model_key,            quel modèle l'a dit, et quand cette prévision a été
--   model_label,          faite ;
--   issued_at
--   op, threshold,        la règle telle qu'elle était à la dernière
--   severity, metric      évaluation ;
--   message,              le message de la règle rempli avec la valeur prévue,
--   recommendation        précédé de « Forecast: » ;
--   notice_hours          l'avance que donnait l'alerte à son ouverture, en
--                         heures : ce qu'on vend, et ce qu'on pourra mesurer ;
--   status                'open', 'dismissed' quand une personne l'a écartée,
--                         'ended' quand elle ne tient plus ;
--   ended_as              pourquoi elle a pris fin : la mesure a franchi le
--                         seuil ('measured', une alerte mesurée prend alors le
--                         relais), la prévision ne le passe plus ('cleared'),
--                         plus aucun modèle montré ne prévoit cette mesure à
--                         cette unité ('not_shown'), ou la règle ne regarde
--                         plus d'avance ('rule').
--
-- Une seule alerte d'avance tient à la fois pour une unité et une règle,
-- ouverte ou écartée. Une alerte écartée le reste tant que la prévision passe
-- le seuil : écarter dit « vu », et l'alerte ne se rouvre pas toute seule.
--
-- Une alerte d'avance ne tient que par sa règle : supprimer la règle retire
-- les alertes d'avance qu'elle a levées.
--
-- Rien ici ne parle d'une personne : une unité du réseau, une mesure agrégée,
-- et ce qu'un modèle en prévoit.

ALTER TABLE app.twin_alert_rule
    ADD COLUMN IF NOT EXISTS as_measured BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS ahead_hours INTEGER NULL;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'twin_alert_rule_ahead_hours_range') THEN
        ALTER TABLE app.twin_alert_rule
            ADD CONSTRAINT twin_alert_rule_ahead_hours_range
            CHECK (ahead_hours IS NULL OR ahead_hours BETWEEN 1 AND 336);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'twin_alert_rule_looks_at_something') THEN
        ALTER TABLE app.twin_alert_rule
            ADD CONSTRAINT twin_alert_rule_looks_at_something
            CHECK (as_measured OR ahead_hours IS NOT NULL);
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS app.twin_alert_ahead (
    id                UUID             PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id        UUID             NOT NULL REFERENCES app.project(id) ON DELETE CASCADE,
    unit_instance_id  UUID             NOT NULL REFERENCES app.ontology_object_instances(id) ON DELETE CASCADE,
    rule_id           UUID             NOT NULL REFERENCES app.twin_alert_rule(id) ON DELETE CASCADE,
    severity          TEXT             NOT NULL CHECK (severity IN ('info', 'warn', 'critical')),
    metric            TEXT             NOT NULL,
    op                TEXT             NOT NULL CHECK (op IN ('<', '>', '>=', '<=', '==')),
    threshold         NUMERIC          NOT NULL,
    crosses_at        TIMESTAMPTZ      NOT NULL,
    step              TEXT             NOT NULL CHECK (step IN ('hour', 'day')),
    low               DOUBLE PRECISION NOT NULL,
    likely            DOUBLE PRECISION NOT NULL,
    high              DOUBLE PRECISION NOT NULL,
    model_key         TEXT             NOT NULL,
    model_label       TEXT             NOT NULL,
    issued_at         TIMESTAMPTZ      NOT NULL,
    message           TEXT             NOT NULL,
    recommendation    TEXT             NOT NULL DEFAULT '',
    notice_hours      DOUBLE PRECISION NOT NULL,
    status            TEXT             NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'dismissed', 'ended')),
    ended_as          TEXT             NULL CHECK (ended_as IN ('measured', 'cleared', 'not_shown', 'rule')),
    created_at        TIMESTAMPTZ      NOT NULL DEFAULT NOW(),
    dismissed_at      TIMESTAMPTZ      NULL,
    ended_at          TIMESTAMPTZ      NULL
);

-- Une seule alerte d'avance qui tient, par unité et par règle.
CREATE UNIQUE INDEX IF NOT EXISTS twin_alert_ahead_standing_idx
    ON app.twin_alert_ahead (project_id, unit_instance_id, rule_id)
    WHERE status IN ('open', 'dismissed');

-- Ce que le fil d'alertes lit : celles qui sont ouvertes, la plus proche d'abord.
CREATE INDEX IF NOT EXISTS twin_alert_ahead_open_idx
    ON app.twin_alert_ahead (project_id, status, crosses_at);
