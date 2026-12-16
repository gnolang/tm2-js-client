import {
  describe,
  expect,
  test,
} from "vitest";

import {
  accountWithFields,
  accountWithMultisigPubkey,
  accountWithoutPubkey,
  accountWithPubkey,
  damagedAccounts,
  maxSafeUint,
  uninitializedAccount,
  unsafeUints,
} from "../../../tests/fixtures/accounts.js";
import {
  AccountDecodeError,
  AccountNotInitializedError,
} from "../../index.js";
import {
  extractAccountFromResponse,
  extractAccountNumberFromResponse,
  extractSequenceFromResponse,
} from "./provider.utility.js";
import {
  stringToBase64,
} from "./requests.utility.js";

describe.each([extractAccountFromResponse, extractAccountNumberFromResponse])("%s", (extract) => {
  test.each([null, "", stringToBase64(uninitializedAccount)])("identifies an uninitialized account %#", (data) => {
    expect(() => extract(data)).toThrow(AccountNotInitializedError);
    expect(() => extract(data)).toThrow("account is not initialized");
  });
});

describe.each([extractAccountFromResponse, extractAccountNumberFromResponse, extractSequenceFromResponse])("%s", (extract) => {
  test.each(damagedAccounts)("preserves the decode failure cause %#", (data) => {
    expect(() => extract(stringToBase64(data))).toThrow(AccountDecodeError);
    expect(() => extract(stringToBase64(data))).toThrow(expect.objectContaining({
      cause: expect.any(Error),
    }));
  });
});

test.each([null, "", stringToBase64(uninitializedAccount)])("returns sequence 0 for an uninitialized account %#", (data) => {
  expect(extractSequenceFromResponse(data)).toBe(0);
});

test.each([accountWithoutPubkey, accountWithPubkey, accountWithMultisigPubkey])("extracts an initialized account %#", (data) => {
  expect(extractAccountFromResponse(stringToBase64(data))).toStrictEqual(JSON.parse(data));
  expect(extractAccountNumberFromResponse(stringToBase64(data))).toBe(7);
  expect(extractSequenceFromResponse(stringToBase64(data))).toBe(3);
});

describe("uint64 values above Number.MAX_SAFE_INTEGER", () => {
  test("returns the largest safe values exactly", () => {
    const data = stringToBase64(accountWithFields(maxSafeUint, maxSafeUint));

    expect(extractAccountNumberFromResponse(data)).toBe(Number.MAX_SAFE_INTEGER);
    expect(extractSequenceFromResponse(data)).toBe(Number.MAX_SAFE_INTEGER);
  });

  test.each(unsafeUints)("rejects an unsafe account number %s instead of rounding it", (value) => {
    const data = stringToBase64(accountWithFields(value, "3"));

    expect(() => extractAccountNumberFromResponse(data)).toThrow(AccountDecodeError);
    expect(() => extractAccountNumberFromResponse(data)).toThrow(expect.objectContaining({
      cause: expect.objectContaining({
        message: expect.stringContaining(value),
      }),
    }));
    expect(extractAccountFromResponse(data).BaseAccount.account_number).toBe(value);
    expect(extractSequenceFromResponse(data)).toBe(3);
  });

  test.each(unsafeUints)("rejects an unsafe sequence %s instead of rounding it", (value) => {
    const data = stringToBase64(accountWithFields("7", value));

    expect(() => extractSequenceFromResponse(data)).toThrow(AccountDecodeError);
    expect(() => extractSequenceFromResponse(data)).toThrow(expect.objectContaining({
      cause: expect.objectContaining({
        message: expect.stringContaining(value),
      }),
    }));
    expect(extractAccountFromResponse(data).BaseAccount.sequence).toBe(value);
    expect(extractAccountNumberFromResponse(data)).toBe(7);
  });
});
