import {
  EnglishMnemonic,
  Secp256k1,
} from "@cosmjs/crypto";
import {
  Bip39,
} from "@cosmjs/crypto";
import {
  describe,
  expect,
  test,
  vi,
} from "vitest";

import {
  Any,
} from "../proto/google/protobuf/any.js";
import {
  Tx,
  TxSignature,
} from "../proto/index.js";
import {
  ABCIAccount,
  BroadcastTxSyncResult,
  JSONRPCProvider,
  Status,
  TransactionEndpoint,
} from "../provider/index.js";
import {
  KeySigner,
} from "./key/index.js";
import {
  Signer,
} from "./signer.js";
import {
  Secp256k1PubKeyType,
} from "./types/index.js";
import {
  defaultAddressPrefix,
  encodeCharacterSet,
  generateEntropy,
  generateKeyPair,
  parseSignCoin,
} from "./utility/index.js";
import {
  SignTransactionOptions,
  Wallet,
} from "./wallet.js";

describe("Wallet", () => {
  test("createRandom", async () => {
    const wallet: Wallet = await Wallet.createRandom();

    expect(wallet).not.toBeNull();

    const address: string = await wallet.getAddress();

    expect(address).toHaveLength(40);
  });

  test("connect", async () => {
    const mockProvider = {
    } as JSONRPCProvider;
    const wallet: Wallet = await Wallet.createRandom();

    // Connect the provider
    wallet.connect(mockProvider);

    expect(wallet.getProvider()).toBe(mockProvider);
  });

  test("fromMnemonic", async () => {
    const mnemonic: EnglishMnemonic = new EnglishMnemonic(
      "lens balcony basic cherry half purchase balance soccer solar scissors process eager orchard fatigue rural retire approve crouch repair prepare develop clarify milk suffer",
    );
    const wallet: Wallet = await Wallet.fromMnemonic(mnemonic.toString());

    expect(wallet).not.toBeNull();

    // Fetch the address
    const address: string = await wallet.getAddress();

    expect(address).toBe(
      `${defaultAddressPrefix}1vcjvkjdvckprkcpm7l44plrtg83asfu9geaz90`,
    );
  });

  test("fromPrivateKey", async () => {
    const {
      publicKey,
      privateKey,
    } = await generateKeyPair(
      Bip39.encode(generateEntropy()).toString(),
      0,
    );
    const signer: Signer = new KeySigner(
      privateKey,
      Secp256k1.compressPubkey(publicKey),
    );

    const wallet: Wallet = await Wallet.fromPrivateKey(privateKey);
    const walletSigner: Signer = wallet.getSigner();

    expect(wallet).not.toBeNull();
    expect(await wallet.getAddress()).toBe(await signer.getAddress());
    expect(await walletSigner.getPublicKey()).toEqual(
      await signer.getPublicKey(),
    );
  });

  test("getAccountSequence", async () => {
    const mockSequence = 5;
    const mockProvider = {
      getAccountSequence: vi.fn().mockResolvedValue(mockSequence),
    } as unknown as JSONRPCProvider;

    const wallet: Wallet = await Wallet.createRandom();
    wallet.connect(mockProvider);

    const address: string = await wallet.getAddress();
    const sequence: number = await wallet.getAccountSequence();

    expect(mockProvider.getAccountSequence).toHaveBeenCalledWith(
      address,
      undefined,
    );
    expect(sequence).toBe(mockSequence);
  });

  test("getAccountNumber", async () => {
    const mockAccountNumber = 10;
    const mockProvider = {
      getAccountNumber: vi.fn().mockResolvedValue(mockAccountNumber),
    } as unknown as JSONRPCProvider;

    const wallet: Wallet = await Wallet.createRandom();
    wallet.connect(mockProvider);

    const address: string = await wallet.getAddress();
    const accountNumber: number = await wallet.getAccountNumber();

    expect(mockProvider.getAccountNumber).toHaveBeenCalledWith(
      address,
      undefined,
    );
    expect(accountNumber).toBe(mockAccountNumber);
  });

  test("getBalance", async () => {
    const mockBalance = 100;
    const mockProvider = {
      getBalance: vi.fn().mockResolvedValue(mockBalance),
    } as unknown as JSONRPCProvider;

    const wallet: Wallet = await Wallet.createRandom();
    wallet.connect(mockProvider);

    const address: string = await wallet.getAddress();
    const balance: number = await wallet.getBalance();

    expect(mockProvider.getBalance).toHaveBeenCalledWith(address, "ugnot");
    expect(balance).toBe(mockBalance);
  });

  test("getGasPrice", async () => {
    const mockGasPrice = {
      amount: 100,
      denom: "ugnot",
      gas: 1000,
    };
    const mockProvider = {
      getGasPrice: vi.fn().mockResolvedValue(mockGasPrice),
    } as unknown as JSONRPCProvider;

    const wallet: Wallet = await Wallet.createRandom();
    wallet.connect(mockProvider);

    const gasPrice = await wallet.getGasPrice();

    expect(mockProvider.getGasPrice).toHaveBeenCalled();
    expect(gasPrice).toEqual(mockGasPrice);
  });

  test("estimateGas", async () => {
    const mockTxEstimation = 1000;
    const mockTx = {
    } as Tx;
    const mockProvider = {
      estimateGas: vi.fn().mockResolvedValue(mockTxEstimation),
    } as unknown as JSONRPCProvider;

    const wallet: Wallet = await Wallet.createRandom();
    wallet.connect(mockProvider);

    const estimation: number = await wallet.estimateGas(mockTx);

    expect(mockProvider.estimateGas).toHaveBeenCalledWith(mockTx);
    expect(estimation).toBe(mockTxEstimation);
  });

  test("simulateTx", async () => {
    const mockSimulation = {
      gas_used: 1000n,
    };
    const mockTx = {
    } as Tx;
    const mockProvider = {
      simulateTx: vi.fn().mockResolvedValue(mockSimulation),
    } as unknown as JSONRPCProvider;

    const wallet: Wallet = await Wallet.createRandom();
    wallet.connect(mockProvider);

    const simulation = await wallet.simulateTx(mockTx);

    expect(mockProvider.simulateTx).toHaveBeenCalledWith(mockTx);
    expect(simulation).toBe(mockSimulation);
  });

  test("signTransaction", async () => {
    const mockTx = {
      signatures: [],
      fee: {
        gas_fee: "10ugnot",
        gas_wanted: 10n,
      },
      messages: [],
    } as unknown as Tx;

    const mockStatus = {
      node_info: {
        version_set: [],
        version: "",
        net_address: "",
        software: "",
        channels: "",
        monkier: "",
        other: {
          tx_index: "",
          rpc_address: "",
        },
        network: "testchain",
      },
    } as unknown as Status;

    const mockAccount: ABCIAccount = {
      BaseAccount: {
        address: "",
        coins: "",
        public_key: null,
        account_number: "",
        sequence: "",
      },
    };
    const mockProvider = {
      getStatus: vi.fn().mockResolvedValue(mockStatus),
      getAccount: vi.fn().mockResolvedValue(mockAccount),
    } as unknown as JSONRPCProvider;

    const wallet: Wallet = await Wallet.createRandom();
    wallet.connect(mockProvider);

    const emptyDecodeCallback = (_: Any[]): unknown[] => {
      return [];
    };
    const signedTx: Tx = await wallet.signTransaction(
      mockTx,
      emptyDecodeCallback,
    );

    expect(mockProvider.getStatus).toHaveBeenCalled();
    expect(mockProvider.getAccount).toHaveBeenCalled();

    expect(signedTx.signatures).toHaveLength(1);

    const sig: TxSignature = signedTx.signatures[0];
    expect(sig.pub_key?.type_url).toBe(Secp256k1PubKeyType);
    expect(sig.pub_key?.value).not.toBeNull();
    expect(sig.signature).not.toBeNull();
    expect(sig.session_addr).toBe("");
  });

  test("signTransactionWithAllOpts", async () => {
    const mockTx = {
      signatures: [],
      fee: {
        gas_fee: "10ugnot",
        gas_wanted: 10n,
      },
      messages: [],
    } as unknown as Tx;

    const opts: SignTransactionOptions = {
      accountNumber: "42",
      sequence: "42",
    };

    const mockStatus = {
      node_info: {
        version_set: [],
        version: "",
        net_address: "",
        software: "",
        channels: "",
        monkier: "",
        other: {
          tx_index: "",
          rpc_address: "",
        },
        network: "testchain",
      },
    } as unknown as Status;

    const mockAccount: ABCIAccount = {
      BaseAccount: {
        address: "",
        coins: "",
        public_key: null,
        account_number: "",
        sequence: "",
      },
    };
    const mockProvider = {
      getStatus: vi.fn().mockResolvedValue(mockStatus),
      getAccount: vi.fn().mockResolvedValue(mockAccount),
    } as unknown as JSONRPCProvider;

    const wallet: Wallet = await Wallet.createRandom();
    wallet.connect(mockProvider);

    const emptyDecodeCallback = (_: Any[]): unknown[] => {
      return [];
    };
    const signedTx: Tx = await wallet.signTransaction(
      mockTx,
      emptyDecodeCallback,
      opts,
    );

    expect(mockProvider.getStatus).toHaveBeenCalled();
    expect(mockProvider.getAccount).not.toHaveBeenCalled();

    expect(signedTx.signatures).toHaveLength(1);

    const sig: TxSignature = signedTx.signatures[0];
    expect(sig.pub_key?.type_url).toBe(Secp256k1PubKeyType);
    expect(sig.pub_key?.value).not.toBeNull();
    expect(sig.signature).not.toBeNull();
  });

  test.each(["1000000ugnot", "1000000 ugnot", " 1000000ugnot ", "01000000ugnot"])("signTransaction canonicalizes %s with a Ledger compatible payload", async (gasFee) => {
    const mockTx = {
      signatures: [],
      fee: {
        gas_fee: gasFee,
        gas_wanted: 200000n,
      },
      messages: [],
      memo: "hello",
    } as unknown as Tx;

    const mockStatus = {
      node_info: {
        network: "dev",
      },
    } as unknown as Status;

    const mockProvider = {
      getStatus: vi.fn().mockResolvedValue(mockStatus),
    } as unknown as JSONRPCProvider;

    const wallet: Wallet = await Wallet.createRandom();
    wallet.connect(mockProvider);

    const signSpy = vi.spyOn(wallet.getSigner(), "signData");

    const signedTx: Tx = await wallet.signTransaction(
      mockTx,
      () => null as unknown as unknown[],
      {
        accountNumber: "42",
        sequence: "7",
      },
    );
    expect(signedTx.signatures).toHaveLength(1);

    expect(signedTx.fee).toEqual({
      gas_fee: "1000000ugnot",
      gas_wanted: 200000n,
    });

    // Pinned to the payload rendered by tm2 (std.GetSignaturePayload)
    const expected
      = "{\"account_number\":\"42\",\"chain_id\":\"dev\",\"fee\":{\"amount\":[{\"amount\":\"1000000\",\"denom\":\"ugnot\"}],\"gas\":\"200000\"},\"memo\":\"hello\",\"msgs\":null,\"sequence\":\"7\"}";
    const signBytes = signSpy.mock.calls[0][0] as Uint8Array;
    expect(Buffer.from(signBytes).toString("utf8")).toBe(expected);
  });

  test("encodeCharacterSet matches Go JSON escaping", () => {
    expect(encodeCharacterSet("<>&\u2028\u2029😀")).toBe("\\u003c\\u003e\\u0026\\u2028\\u2029😀");
  });

  const signWithText = async (field: "memo" | "message", text: string) => {
    const wallet = await Wallet.createRandom();
    wallet.connect({
      getStatus: vi.fn().mockResolvedValue({
        node_info: {
          network: "dev",
        },
      }),
    } as unknown as JSONRPCProvider);
    const signSpy = vi.spyOn(wallet.getSigner(), "signData");
    const tx = Tx.create({
      fee: {
        gas_fee: "10ugnot",
        gas_wanted: 10n,
      },
      memo: field === "memo" ? text : "",
    });
    const msgs = [
      {
        value: {
          text: field === "message" ? text : "",
        },
      },
    ];
    const signing = wallet.signTransaction(tx, () => msgs, {
      accountNumber: "42",
      sequence: "7",
    });

    return {
      signing,
      signSpy,
      tx,
      msgs,
    };
  };

  test.each(["a\ud800b", "a\udc00b", "😀\ud800"].flatMap(text => [["memo", text], ["message", text]] as const))(
    "signTransaction rejects a lone surrogate in %s: %s",
    async (field, text) => {
      const {
        signing,
        signSpy,
      } = await signWithText(field, text);

      await expect(signing).rejects.toThrow("invalid sign payload: string contains a lone surrogate");
      expect(signSpy).not.toHaveBeenCalled();
    },
  );

  test.each(["😀", "\u2028\u2029", "\\ud800"].flatMap(text => [["memo", text], ["message", text]] as const))(
    "signTransaction signs well-formed Unicode in %s: %s",
    async (field, text) => {
      const {
        signing,
        signSpy,
        tx,
        msgs,
      } = await signWithText(field, text);

      expect((await signing).signatures).toHaveLength(1);
      const signJson = Buffer.from(signSpy.mock.calls[0][0]).toString("utf8");
      expect(JSON.parse(signJson)).toMatchObject({
        memo: tx.memo,
        msgs,
      });
      expect(signJson).not.toMatch(/[\u2028\u2029]/u);
    },
  );

  test.each(["0ugnot", "", undefined])("signTransaction rejects a non-positive fee before network calls: %s", async (gasFee) => {
    const wallet = await Wallet.createRandom();
    const getStatus = vi.fn().mockResolvedValue({
      node_info: {
        network: "dev",
      },
    });
    wallet.connect({
      getStatus,
    } as unknown as JSONRPCProvider);
    const tx = Tx.create({
      fee: {
        gas_wanted: 200000n,
      },
    });
    tx.fee!.gas_fee = gasFee as unknown as string;

    const signSpy = vi.spyOn(wallet.getSigner(), "signData");
    await expect(wallet.signTransaction(tx, () => [], {
      accountNumber: "42",
      sequence: "7",
    })).rejects.toThrow("transaction fee must be a positive amount");
    expect(getStatus).not.toHaveBeenCalled();
    expect(signSpy).not.toHaveBeenCalled();
  });

  test("parseSignCoin", () => {
    const ugnot = (amount: string) => [
      {
        denom: "ugnot",
        amount,
      },
    ];

    expect(parseSignCoin("1000000ugnot")).toEqual(ugnot("1000000"));
    expect(parseSignCoin("0001000000ugnot")).toEqual(ugnot("1000000"));
    expect(parseSignCoin("1000000 ugnot")).toEqual(ugnot("1000000"));
    expect(parseSignCoin("\u00851ugnot\u0085")).toEqual(ugnot("1"));
    expect(parseSignCoin(`1${"a".repeat(274)}`)).toEqual([
      {
        denom: "a".repeat(274),
        amount: "1",
      },
    ]);
    expect(parseSignCoin("9223372036854775807ugnot")).toEqual(
      ugnot("9223372036854775807"),
    );
    expect(parseSignCoin("5/gno.land/r/demo/foo:tok")).toEqual([
      {
        denom: "/gno.land/r/demo/foo:tok",
        amount: "5",
      },
    ]);

    expect(parseSignCoin("0ugnot")).toEqual([]);
    expect(parseSignCoin("")).toEqual([]);
    expect(parseSignCoin(undefined)).toEqual([]);

    expect(() => parseSignCoin("ugnot")).toThrow("invalid coin format");
    expect(() => parseSignCoin("1000000UGNOT")).toThrow("invalid coin format");
    expect(() => parseSignCoin("5ab")).toThrow("invalid coin format");
    expect(() => parseSignCoin("   ")).toThrow("invalid coin format");
    expect(() => parseSignCoin("1\u00A0ugnot")).toThrow("invalid coin format");
    expect(() => parseSignCoin("\uFEFF1ugnot")).toThrow("invalid coin format");
    expect(() => parseSignCoin(`1${"a".repeat(275)}`)).toThrow("invalid coin format");
    expect(() => parseSignCoin(`${"0".repeat(290)}ugnot`)).toThrow("invalid coin format");
    expect(() => parseSignCoin("9223372036854775808ugnot")).toThrow(
      "coin amount out of range",
    );
  });

  test("sendTransaction", async () => {
    const mockTx = {
      signatures: [],
      fee: {
        gas_fee: "10ugnot",
        gas_wanted: 10n,
      },
      messages: [],
      memo: "",
    } as unknown as Tx;

    const mockTxHash = "tx hash";

    const mockStatus = {
      node_info: {
        version_set: [],
        version: "",
        net_address: "",
        software: "",
        channels: "",
        monkier: "",
        other: {
          tx_index: "",
          rpc_address: "",
        },
        network: "testchain",
      },
    } as unknown as Status;

    const mockTransaction: BroadcastTxSyncResult = {
      error: null,
      data: null,
      Log: "",
      hash: mockTxHash,
    };

    const mockProvider = {
      getStatus: vi.fn().mockResolvedValue(mockStatus),
      getAccountNumber: vi.fn().mockResolvedValue(10),
      getAccountSequence: vi.fn().mockResolvedValue(10),
      sendTransaction: vi.fn().mockResolvedValue(mockTransaction),
    } as unknown as JSONRPCProvider;

    const wallet: Wallet = await Wallet.createRandom();
    wallet.connect(mockProvider);

    const tx: BroadcastTxSyncResult = await wallet.sendTransaction(
      mockTx,
      TransactionEndpoint.BROADCAST_TX_SYNC,
    );

    expect(tx.hash).toBe(mockTxHash);
  });
});

describe("Wallet signTransaction for a session", () => {
  const sessionTx = () => ({
    signatures: [],
    fee: {
      gas_fee: "1000000ugnot",
      gas_wanted: 200000n,
    },
    messages: [],
    memo: "hello",
  } as unknown as Tx);

  const sessionWallet = async () => {
    const wallet: Wallet = await Wallet.createRandom();
    const mockProvider = {
      getStatus: vi.fn().mockResolvedValue({
        node_info: {
          network: "dev",
        },
      }),
      getAccount: vi.fn(),
    } as unknown as JSONRPCProvider;
    wallet.connect(mockProvider);

    return {
      wallet,
      mockProvider,
    };
  };

  test("sets session_addr and signs the session account's number and sequence", async () => {
    const {
      wallet,
      mockProvider,
    } = await sessionWallet();
    const sessionAddress = await wallet.getAddress();
    const signSpy = vi.spyOn(wallet.getSigner(), "signData");

    const signedTx: Tx = await wallet.signTransaction(
      sessionTx(),
      () => null as unknown as unknown[],
      {
        accountNumber: "42",
        sequence: "7",
        sessionAddress,
      },
    );

    expect(mockProvider.getAccount).not.toHaveBeenCalled();
    expect(signedTx.signatures).toHaveLength(1);
    expect(signedTx.signatures[0].session_addr).toBe(sessionAddress);

    // session_addr is not part of the sign bytes (std.GetSignaturePayload)
    const expected
      = "{\"account_number\":\"42\",\"chain_id\":\"dev\",\"fee\":{\"amount\":[{\"amount\":\"1000000\",\"denom\":\"ugnot\"}],\"gas\":\"200000\"},\"memo\":\"hello\",\"msgs\":null,\"sequence\":\"7\"}";
    const signBytes = signSpy.mock.calls[0][0] as Uint8Array;
    expect(Buffer.from(signBytes).toString("utf8")).toBe(expected);

    // and it survives the wire encoding (TxSignature field 3)
    const decoded = Tx.decode(Tx.encode(signedTx).finish());
    expect(decoded.signatures[0].session_addr).toBe(sessionAddress);
  });

  test.each([
    {
      accountNumber: undefined,
      sequence: "7",
    },
    {
      accountNumber: "42",
      sequence: undefined,
    },
    {
      accountNumber: undefined,
      sequence: undefined,
    },
  ])("requires the session account's number and sequence (%o)", async (account) => {
    const {
      wallet,
      mockProvider,
    } = await sessionWallet();
    const sessionAddress = await wallet.getAddress();

    await expect(wallet.signTransaction(
      sessionTx(),
      () => null as unknown as unknown[],
      {
        ...account,
        sessionAddress,
      },
    )).rejects.toThrow("signing for a session requires the session account's accountNumber and sequence");
    expect(mockProvider.getAccount).not.toHaveBeenCalled();
  });

  test("refuses a session address that is not the wallet's own", async () => {
    const {
      wallet,
    } = await sessionWallet();
    const other: Wallet = await Wallet.createRandom();
    const otherAddress = await other.getAddress();

    await expect(wallet.signTransaction(
      sessionTx(),
      () => null as unknown as unknown[],
      {
        accountNumber: "42",
        sequence: "7",
        sessionAddress: otherAddress,
      },
    )).rejects.toThrow(`session address ${otherAddress} is not this wallet's address`);
  });

  test("an empty session address signs as the master key", async () => {
    const {
      wallet,
    } = await sessionWallet();

    const signedTx: Tx = await wallet.signTransaction(
      sessionTx(),
      () => null as unknown as unknown[],
      {
        accountNumber: "42",
        sequence: "7",
        sessionAddress: "",
      },
    );

    expect(signedTx.signatures[0].session_addr).toBe("");
  });
});
