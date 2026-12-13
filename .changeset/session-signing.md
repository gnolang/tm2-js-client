---
"@gnolang/tm2-js-client": minor
---

Sign for a gno account session: `signTransaction` takes a `sessionAddress` option and sets it as the signature's `session_addr`, so a wallet holding a session key can sign for its master account. Pass the session account's `accountNumber` and `sequence` with it (they live under the master account, at `auth/accounts/<master>/session/<session>`). Without the option, signatures are master-key signatures as before.
