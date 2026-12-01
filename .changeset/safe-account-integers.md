---
"@gnolang/tm2-js-client": patch
---

`getAccountSequence` and `getAccountNumber` no longer silently round uint64 values above `Number.MAX_SAFE_INTEGER` (for example `"9007199254740993"` used to come back as `9007199254740992`). They now reject with `AccountDecodeError`, whose `cause` is a `RangeError` naming the value. Use `getAccount` to read such values exactly as strings. The return types are unchanged.
