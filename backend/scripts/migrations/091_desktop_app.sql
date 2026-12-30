-- ============================================================================
-- L'application de bureau se télécharge depuis le Studio, par les seules
-- personnes choisies.
-- Migration 091 : app.desktop_access, app.desktop_installer,
--                 app.desktop_installer_part
-- ============================================================================
--
-- Le dépôt est public : y déposer l'installateur le donnerait à tout le monde.
-- Il est donc gardé ici, et servi par l'API à qui en a reçu l'accès.
--
-- L'accès ne suit pas le rôle. Un administrateur peut changer les rôles, donc
-- se donner celui qu'il veut ; cette liste-ci n'est ouverte qu'à qui a
-- may_grant, et may_grant ne se donne pas depuis le logiciel.
--
--   desktop_access          qui peut télécharger ; may_grant : peut aussi
--                           choisir les autres et déposer une version ;
--   desktop_installer       une version ; ready : reçue en entier et vérifiée ;
--   desktop_installer_part  ses octets, en morceaux, pour ne jamais tenir le
--                           fichier entier en mémoire.
--
-- Au départ, may_grant va aux propriétaires qui existent le jour où cette
-- migration passe. Un propriétaire créé plus tard ne le reçoit pas.

CREATE TABLE IF NOT EXISTS app.desktop_access (
    user_id     UUID        PRIMARY KEY REFERENCES app.users(id) ON DELETE CASCADE,
    may_grant   BOOLEAN     NOT NULL DEFAULT FALSE,
    granted_by  UUID        NULL REFERENCES app.users(id) ON DELETE SET NULL,
    granted_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO app.desktop_access (user_id, may_grant)
SELECT DISTINCT user_id, TRUE FROM app.organization_members WHERE role = 'owner'
ON CONFLICT (user_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS app.desktop_installer (
    id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    version     TEXT        NOT NULL,
    size        BIGINT      NOT NULL CHECK (size > 0),
    sha256      TEXT        NULL,
    ready       BOOLEAN     NOT NULL DEFAULT FALSE,
    uploaded_by UUID        NULL REFERENCES app.users(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS app.desktop_installer_part (
    installer_id UUID    NOT NULL REFERENCES app.desktop_installer(id) ON DELETE CASCADE,
    n            INTEGER NOT NULL CHECK (n >= 0),
    bytes        BYTEA   NOT NULL,
    PRIMARY KEY (installer_id, n)
);
