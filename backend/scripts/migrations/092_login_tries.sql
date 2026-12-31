-- ============================================================================
-- Les essais de connexion sont comptés, et arrêtés après dix.
-- Migration 092 : app.login_tries
-- ============================================================================
--
-- Rien ne limitait les essais : on pouvait deviner un code sans arrêt.
--
-- Le compte se fait par courriel, pas par adresse réseau : une adresse se
-- change, et l'en-tête qui la donne peut être inventé. Il est gardé ici pour
-- qu'un redémarrage de l'API ne le remette pas à zéro. Un courriel sans compte
-- est compté de la même façon, donc un refus ne dit pas si le compte existe.
--
-- Seule l'empreinte du courriel est gardée : on tape parfois autre chose dans
-- cette case. Une connexion réussie efface la ligne ; les autres partent après
-- un jour.

CREATE TABLE IF NOT EXISTS app.login_tries (
    email_hash TEXT        PRIMARY KEY,
    tries      INTEGER     NOT NULL DEFAULT 1,
    since      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS login_tries_since_idx ON app.login_tries (since);
