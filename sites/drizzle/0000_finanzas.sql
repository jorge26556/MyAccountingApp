CREATE TABLE finanzas (
  slot TEXT PRIMARY KEY CHECK (slot IN ('original','activo')),
  propietario TEXT,
  revision INTEGER NOT NULL CHECK (revision > 0),
  nonce BLOB NOT NULL,
  contenido BLOB NOT NULL,
  actualizado TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
