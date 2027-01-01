-- ============================================================================
-- Une clé de modèle se colle dans le Studio, sans passer par l'hébergeur.
-- Migration 094 : app.server_keys
-- ============================================================================
--
-- La clé Claude était une variable de l'hébergeur : la remplacer demandait
-- d'aller la changer là-bas, puis un redémarrage. Elle se garde maintenant ici,
-- et la variable reste le recours quand la ligne n'existe pas.
--
-- La clé est chiffrée par l'API avant d'arriver dans cette table. Ce qui la
-- déchiffre n'est pas dans la base : une copie de la base ne la donne pas.
-- Seule la fin de la clé est lisible, pour la reconnaître à l'écran.
--
-- Une ligne par fournisseur, pour tout le serveur et non par organisation :
-- seul le compte qui porte `may_grant` (migration 091) peut l'écrire.

CREATE TABLE IF NOT EXISTS app.server_keys (
    name     TEXT        PRIMARY KEY CHECK (name IN ('anthropic')),
    sealed   TEXT        NOT NULL,
    ends     TEXT        NOT NULL CHECK (length(ends) <= 4),
    saved_by UUID        REFERENCES app.users(id) ON DELETE SET NULL,
    saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
