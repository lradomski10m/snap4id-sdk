# Partner files

One pair per partner id, in the directory `PURCHASE_VERIFIER_PARTNERS_DIR` points to:

- `<partner_id>.config.json`: apps, product ids, allowed environments (see the JSON Schema `partner-config.schema.json`).
- `<partner_id>.key.json`: `{ "key_id": "<id core returned>", "private_key_pem": "<Ed25519 PKCS #8 PEM>" }`
  (mode `0600`).

Never commit either file. Generate the key with `openssl genpkey -algorithm ed25519` and register its public half
as described in the docs site page "You check: our verifier server" (`set-up-payments/our-verifier-server`).
