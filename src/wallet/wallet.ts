import {
  Bip39,
  Secp256k1,
} from "@cosmjs/crypto";
import {
  LedgerConnector,
} from "@cosmjs/ledger-amino";

import {
  Any,
  PubKeySecp256k1,
  ResponseDeliverTx,
  Tx,
  TxSignature,
} from "../proto/index.js";
import {
  BroadcastTransactionMap,
  GasPrice,
  Provider,
  Status,
  uint8ArrayToBase64,
} from "../provider/index.js";
import {
  KeySigner,
} from "./key/index.js";
import {
  LedgerSigner,
} from "./ledger/index.js";
import {
  Signer,
} from "./signer.js";
import {
  AccountWalletOption,
  CreateWalletOptions,
  Secp256k1PubKeyType,
  TxSignPayload,
} from "./types/index.js";
import {
  encodeCharacterSet,
  generateEntropy,
  generateKeyPair,
  parseSignCoin,
  sortedJsonStringify,
  stringToUTF8,
} from "./utility/index.js";
/**
 * Reports whether any string or key in the value contains a lone UTF-16 surrogate
 * @param {unknown} value the value to inspect
 */
const hasLoneSurrogate = (value: unknown): boolean => {
  if (typeof value === "string") {
    return /[\uD800-\uDFFF]/u.test(value);
  }
  if (typeof value !== "object" || value === null) {
    return false;
  }
  return Object.entries(value).some(([key, v]) => hasLoneSurrogate(key) || hasLoneSurrogate(v));
};

export interface SignTransactionOptions {
  accountNumber?: string
  sequence?: string
  /**
   * The bech32 address of the session account this wallet signs for, when its
   * key is a session key of the message signer (gno account sessions). It is
   * set as the signature's `session_addr`, so the node verifies the signature
   * against that session account of the signer rather than the signer's own
   * account. It is the address of this wallet's own key. `accountNumber` and
   * `sequence` must be the session account's (ABCI query
   * `auth/accounts/<signer>/session/<sessionAddress>`), since the wallet
   * cannot look them up
   */
  sessionAddress?: string
}

/**
 * Wallet is a single account abstraction
 * that can interact with the blockchain
 */
export class Wallet {
  protected declare provider: Provider;
  protected declare signer: Signer;

  /**
   * Connects the wallet to the specified {@link Provider}
   * @param {Provider} provider the active {@link Provider}, if any
   */
  connect = (provider: Provider) => {
    this.provider = provider;
  };

  // Wallet initialization //

  /**
   * Generates a private key-based wallet, using a random seed
   * @param {AccountWalletOption} options the account options
   */
  static createRandom = async (
    options?: AccountWalletOption,
  ): Promise<Wallet> => {
    const {
      publicKey,
      privateKey,
    } = await generateKeyPair(
      Bip39.encode(generateEntropy()).toString(),
      0,
    );

    // Initialize the wallet
    const wallet: Wallet = new Wallet();
    wallet.signer = new KeySigner(
      privateKey,
      Secp256k1.compressPubkey(publicKey),
      options?.addressPrefix,
    );

    return wallet;
  };

  /**
   * Generates a custom signer-based wallet
   * @param {Signer} signer the custom signer implementing the Signer interface
   * @param {CreateWalletOptions} options the wallet generation options
   */
  static fromSigner = async (signer: Signer): Promise<Wallet> => {
    // Initialize the wallet
    const wallet: Wallet = new Wallet();
    wallet.signer = signer;

    return wallet;
  };

  /**
   * Generates a bip39 mnemonic-based wallet
   * @param {string} mnemonic the bip39 mnemonic
   * @param {CreateWalletOptions} options the wallet generation options
   */
  static fromMnemonic = async (
    mnemonic: string,
    options?: CreateWalletOptions,
  ): Promise<Wallet> => {
    const {
      publicKey,
      privateKey,
    } = await generateKeyPair(
      mnemonic,
      options?.accountIndex,
    );

    // Initialize the wallet
    const wallet: Wallet = new Wallet();
    wallet.signer = new KeySigner(
      privateKey,
      Secp256k1.compressPubkey(publicKey),
      options?.addressPrefix,
    );

    return wallet;
  };

  /**
   * Generates a private key-based wallet
   * @param {string} privateKey the private key
   * @param {AccountWalletOption} options the account options
   */
  static fromPrivateKey = async (
    privateKey: Uint8Array,
    options?: AccountWalletOption,
  ): Promise<Wallet> => {
    // Derive the public key
    const {
      pubkey: publicKey,
    } = await Secp256k1.makeKeypair(privateKey);

    // Initialize the wallet
    const wallet: Wallet = new Wallet();
    wallet.signer = new KeySigner(
      privateKey,
      Secp256k1.compressPubkey(publicKey),
      options?.addressPrefix,
    );

    return wallet;
  };

  /**
   * Creates a Ledger-based wallet
   * @param {LedgerConnector} connector the Ledger device connector
   * @param {CreateWalletOptions} options the wallet generation options
   */
  static fromLedger = (
    connector: LedgerConnector,
    options?: CreateWalletOptions,
  ): Wallet => {
    const wallet: Wallet = new Wallet();

    wallet.signer = new LedgerSigner(
      connector,
      options?.accountIndex ?? 0,
      options?.addressPrefix,
    );

    return wallet;
  };

  // Account manipulation //

  /**
   * Fetches the address associated with the wallet
   */
  getAddress = (): Promise<string> => {
    return this.signer.getAddress();
  };

  /**
   * Fetches the account sequence for the wallet. Returns 0 if the account is not initialized.
   * Rejects with AccountDecodeError if the account response is malformed.
   * @param {number} [height=latest] the block height
   */
  getAccountSequence = async (height?: number): Promise<number> => {
    if (!this.provider) {
      throw new Error("provider not connected");
    }

    // Get the address
    const address: string = await this.getAddress();

    return this.provider.getAccountSequence(address, height);
  };

  /**
   * Fetches the account number for the wallet. Errors out if the
   * account is not initialized
   * @param {number} [height=latest] the block height
   */
  getAccountNumber = async (height?: number): Promise<number> => {
    if (!this.provider) {
      throw new Error("provider not connected");
    }

    // Get the address
    const address: string = await this.getAddress();

    return this.provider.getAccountNumber(address, height);
  };

  /**
   * Fetches the account balance for the specific denomination
   * @param {string} [denomination=ugnot] the fund denomination
   */
  getBalance = async (denomination?: string): Promise<number> => {
    if (!this.provider) {
      throw new Error("provider not connected");
    }

    // Get the address
    const address: string = await this.getAddress();

    return this.provider.getBalance(
      address,
      denomination ? denomination : "ugnot",
    );
  };

  /**
   * Fetches the current minimum gas price, or null when the node has none configured.
   * Divide `amount` by `gas` for the floating-point price per gas unit, and round up
   * when using it to calculate a fee.
   */
  getGasPrice = async (): Promise<GasPrice | null> => {
    if (!this.provider) {
      throw new Error("provider not connected");
    }

    return this.provider.getGasPrice();
  };

  /**
   * Estimates the gas limit for the transaction
   * @param {Tx} tx the transaction that needs estimating
   */
  estimateGas = async (tx: Tx): Promise<bigint> => {
    if (!this.provider) {
      throw new Error("provider not connected");
    }

    return this.provider.estimateGas(tx);
  };

  /**
   * Simulates the transaction and returns the node's ResponseDeliverTx
   * @param {Tx} tx the transaction to simulate
   */
  simulateTx = async (tx: Tx): Promise<ResponseDeliverTx> => {
    if (!this.provider) {
      throw new Error("provider not connected");
    }

    return this.provider.simulateTx(tx);
  };

  /**
   * Returns the connected provider, if any
   */
  getProvider = (): Provider => {
    return this.provider;
  };

  /**
   * Generates a transaction signature, and appends it to the transaction
   * @param {Tx} tx the transaction to be signed
   * @param {(messages: Any[]) => any[]} decodeTxMessages tx message decode callback
   * that should expand the concrete message fields into an object. Required because
   * the transaction sign bytes are generated using sorted JSON, which requires
   * encoded message values to be decoded for sorting
   * @param {SignTransactionOptions} [opts] the account number and sequence to sign with,
   * and the session account to sign for, if any
   */
  signTransaction = async (
    tx: Tx,
    decodeTxMessages: (messages: Any[]) => unknown[],
    opts?: SignTransactionOptions,
  ): Promise<Tx> => {
    if (!this.provider) {
      throw new Error("provider not connected");
    }

    // Make sure the tx fee is initialized
    if (!tx.fee) {
      throw new Error("invalid transaction fee provided");
    }

    const feeCoins = parseSignCoin(tx.fee.gas_fee);
    if (feeCoins.length === 0) {
      throw new Error("transaction fee must be a positive amount");
    }

    // Extract the relevant chain data
    const status: Status = await this.provider.getStatus();
    const chainID: string = status.node_info.network;

    // Extract the relevant account data
    let accountNumber = opts?.accountNumber;
    let accountSequence = opts?.sequence;
    const sessionAddress = opts?.sessionAddress ?? "";
    if (sessionAddress !== "") {
      // A session account lives under its master account, not at its own
      // address, so the lookup below would find the wrong account (or none)
      if (accountNumber === undefined || accountSequence === undefined) {
        throw new Error("signing for a session requires the session account's accountNumber and sequence");
      }
      // The session account holds this key, so any other address fails on chain
      const address: string = await this.getAddress();
      if (sessionAddress !== address) {
        throw new Error(`session address ${sessionAddress} is not this wallet's address ${address}`);
      }
    }
    if (accountNumber === undefined || accountSequence === undefined) {
      const address: string = await this.getAddress();
      const account = await this.provider.getAccount(address);
      if (accountNumber === undefined) {
        accountNumber = account.BaseAccount.account_number;
      }
      if (accountSequence === undefined) {
        accountSequence = account.BaseAccount.sequence;
      }
    }
    const publicKey: Uint8Array = await this.signer.getPublicKey();

    // Create the signature payload
    const signPayload: TxSignPayload = {
      chain_id: chainID,
      account_number: accountNumber,
      sequence: accountSequence,
      fee: {
        amount: feeCoins,
        gas: tx.fee.gas_wanted.toString(10),
      },
      msgs: decodeTxMessages(tx.messages), // unrolled message objects
      memo: tx.memo,
    };

    // Protobuf encoding replaces lone surrogates with U+FFFD,
    // so the node would verify different bytes than the ones signed
    if (hasLoneSurrogate(signPayload)) {
      throw new Error("invalid sign payload: string contains a lone surrogate");
    }

    // The TM2 node does signature verification using
    // a sorted JSON object, so the payload needs to be sorted
    // before signing
    const signBytes: Uint8Array = stringToUTF8(
      encodeCharacterSet(sortedJsonStringify(signPayload)),
    );

    // The public key needs to be encoded using protobuf for Amino
    const wrappedKey: PubKeySecp256k1 = {
      key: publicKey,
    };

    // Generate the signature
    const txSignature: TxSignature = {
      pub_key: {
        type_url: Secp256k1PubKeyType,
        value: PubKeySecp256k1.encode(wrappedKey).finish(),
      },
      signature: await this.getSigner().signData(signBytes),
      // Not part of the sign bytes: it tells the node which account to verify against
      session_addr: sessionAddress,
    };

    // Append the signature
    return {
      ...tx,
      fee: {
        ...tx.fee,
        gas_fee: `${feeCoins[0].amount}${feeCoins[0].denom}`,
      },
      signatures: [...tx.signatures, txSignature],
    };
  };

  /**
   * Encodes and sends the transaction. If the type of endpoint
   * is a broadcast commit, waits for the transaction to be committed to the chain.
   * The transaction needs to be signed beforehand.
   * Returns the broadcast result for the chosen endpoint, with an uppercase hexadecimal hash field.
   * @param {Tx} tx the signed transaction
   * @param {BroadcastType} endpoint the transaction broadcast type (sync / commit)
   */
  async sendTransaction<K extends keyof BroadcastTransactionMap>(
    tx: Tx,
    endpoint: K,
  ): Promise<BroadcastTransactionMap[K]["result"]> {
    if (!this.provider) {
      throw new Error("provider not connected");
    }

    // Encode the transaction to base-64
    const encodedTx: string = uint8ArrayToBase64(Tx.encode(tx).finish());

    // Send the encoded transaction
    return this.provider.sendTransaction(encodedTx, endpoint);
  }

  /**
   * Returns the associated signer
   */
  getSigner = (): Signer => {
    return this.signer;
  };
}
