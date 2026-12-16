import {
  type AbciQueryParams,
  Tm2Client,
} from "@gnolang/tm2-rpc";

export type {
  AbciQueryParams,
} from "@gnolang/tm2-rpc";
export {
  Tm2Client,
} from "@gnolang/tm2-rpc";

import {
  ResponseDeliverTx,
  Tx,
} from "../proto/index.js";
import {
  TransactionEndpoint,
} from "./endpoints.js";
import {
  ABCIAccount,
  ABCIErrorKey,
  ABCIResponse,
  BlockInfo,
  BlockResult,
  BroadcastAsGeneric,
  BroadcastTransactionMap,
  BroadcastTxCommitResult,
  BroadcastTxSyncResult,
  ConsensusParams,
  GasPrice,
  NetworkInfo,
  Status,
  TxResult,
} from "./types/index.js";
import {
  constructRequestError,
} from "./utility/errors.utility.js";
import {
  adaptAbciQueryResponse,
  adaptBlockResponse,
  adaptBlockResultsResponse,
  adaptBroadcastTxCommitResponse,
  adaptBroadcastTxSyncResponse,
  adaptConsensusParamsResponse,
  adaptNetInfoResponse,
  adaptStatusResponse,
  adaptTxResponse,
  extractAccountFromResponse,
  extractAccountNumberFromResponse,
  extractBalanceFromResponse,
  extractSequenceFromResponse,
  extractSimulateFromResponse,
  parseABCI,
  waitForTransaction,
} from "./utility/index.js";
import {
  convertRPCError,
} from "./utility/rpc-errors.utility.js";

/**
 * Read-only abstraction for accessing blockchain data
 */
export interface Provider {
  /**
   * Performs an arbitrary ABCI query against the application.
   * @param {AbciQueryParams} params the application-specific query parameters
   * @returns {Promise<ABCIResponse>} the adapted ABCI query response
   * @throws the mapped TM2 error when the ABCI response reports an error
   * @throws {CodeExecutionRefusedError} on nodes with rpc.allow_code_execution = false
   */
  abciQuery(params: AbciQueryParams): Promise<ABCIResponse>

  // Account-specific methods //

  /**
   * Fetches the denomination balance of the account
   * @param {string} address the bech32 address of the account
   * @param {string} [denomination=ugnot] the balance denomination
   * @param {number} [height=0] the height for querying.
   * If omitted, the latest height is used
   */
  getBalance(
    address: string,
    denomination?: string,
    height?: number
  ): Promise<number>

  /**
   * Fetches the account sequence. Returns 0 if the account is not initialized.
   * Rejects with AccountDecodeError if the account response is malformed
   * or the sequence exceeds Number.MAX_SAFE_INTEGER.
   * @param {string} address the bech32 address of the account
   * @param {number} [height=0] the height for querying.
   * If omitted, the latest height is used.
   * @deprecated use {@link getAccount} instead
   */
  getAccountSequence(address: string, height?: number): Promise<number>

  /**
   * Fetches the account number. Errors out if the account
   * is not initialized. Rejects with AccountDecodeError if the account
   * response is malformed or the number exceeds Number.MAX_SAFE_INTEGER.
   * @param {string} address the bech32 address of the account
   * @param {number} [height=0] the height for querying.
   * If omitted, the latest height is used
   * @deprecated use {@link getAccount} instead
   */
  getAccountNumber(address: string, height?: number): Promise<number>

  /**
   * Fetches the account. Errors out if the account
   * is not initialized
   * @param {string} address the bech32 address of the account
   * @param {number} [height=0] the height for querying.
   * If omitted, the latest height is used
   */
  getAccount(address: string, height?: number): Promise<ABCIAccount>

  /**
   * Fetches the block at the specific height, if any
   * @param {number} height the height for querying
   */
  getBlock(height: number): Promise<BlockInfo>

  /**
   * Fetches the block at the specific height, if any
   * @param {number} height the height for querying
   */
  getBlockResult(height: number): Promise<BlockResult>

  /**
   * Fetches the latest block number from the chain
   */
  getBlockNumber(): Promise<number>

  // Network-specific methods //

  /**
   * Fetches the network information
   */
  getNetwork(): Promise<NetworkInfo>

  /**
   * Fetches the consensus params for the specific block height
   * @param {number} height the height for querying
   */
  getConsensusParams(height: number): Promise<ConsensusParams>

  /**
   * Fetches the current node status
   */
  getStatus(): Promise<Status>

  /**
   * Fetches the current minimum gas price, or null when the node has none configured.
   * Divide `amount` by `gas` for the floating-point price per gas unit, and round up
   * when using it to calculate a fee.
   */
  getGasPrice(): Promise<GasPrice | null>

  /**
   * Estimates the gas limit for the transaction
   * @param {Tx} tx the transaction that needs estimating
   * @throws {CodeExecutionRefusedError} on nodes with rpc.allow_code_execution = false
   */
  estimateGas(tx: Tx): Promise<bigint>

  /**
   * Simulates the transaction and returns the node's ResponseDeliverTx,
   * including gas usage and emitted events
   * @param {Tx} tx the transaction to simulate
   * @throws {TM2Error} when the simulated transaction fails
   * @throws {CodeExecutionRefusedError} on nodes with rpc.allow_code_execution = false
   */
  simulateTx(tx: Tx): Promise<ResponseDeliverTx>

  // Transaction specific methods //

  /**
   * Fetches the committed transaction result for the given hash
   * @param {string} hash the hex-encoded transaction hash
   */
  getTransaction(hash: string): Promise<TxResult>

  /**
   * Sends the transaction to the node. If the type of endpoint
   * is a broadcast commit, waits for the transaction to be committed to the chain.
   * The transaction needs to be signed beforehand.
   * Returns the transaction broadcast result.
   * @param {string} tx the base64-encoded signed transaction
   * @param {BroadcastType} endpoint the transaction broadcast type (sync / commit)
   */
  sendTransaction<K extends keyof BroadcastTransactionMap>(
    tx: string,
    endpoint: K
  ): Promise<BroadcastAsGeneric<K>["result"]>

  /**
   * Waits for the transaction to be committed on the chain.
   * NOTE: This method will not take in the fromHeight parameter once
   * proper transaction indexing is added - the implementation should
   * simply try to fetch the transaction first to see if it's included in a block
   * before starting to wait for it; Until then, this method should be used
   * in the sequence:
   * get latest block -> send transaction -> waitForTransaction(block before send)
   * @param {string} hash The transaction hash in hexadecimal (case-insensitive) or legacy base64
   * @param {number} [fromHeight=latest] The block height used to begin the search
   * @param {number} [timeout=15000] Optional wait timeout in MS
   */
  waitForTransaction(
    hash: string,
    fromHeight?: number,
    timeout?: number
  ): Promise<Tx>
}

const requireSuccessfulAbciQuery = (response: ABCIResponse): ABCIResponse => {
  const responseBase = response.response.ResponseBase;
  if (responseBase.Error) {
    throw constructRequestError(
      responseBase.Error[ABCIErrorKey],
      responseBase.Log,
    );
  }
  return response;
};

/**
 * Base provider implementation backed by a Tm2Client.
 * Subclasses only need to provide a static `create()` factory.
 */
export abstract class BaseTm2Provider implements Provider {
  protected readonly client: Tm2Client;

  protected constructor(client: Tm2Client) {
    // Wrap the client once so every call, including ones added later,
    // rejects with a typed RPC error instead of tm2-rpc's JSON-string Error
    this.client = new Proxy(client, {
      get(target, prop) {
        const value = Reflect.get(target, prop);
        if (typeof value !== "function") {
          return value;
        }

        return (...args: unknown[]) => {
          const result = value.apply(target, args);
          return result instanceof Promise
            ? result.catch((error: unknown) => {
              throw convertRPCError(error);
            })
            : result;
        };
      },
    });
  }

  async abciQuery(params: AbciQueryParams): Promise<ABCIResponse> {
    const rpcResponse = await this.client.abciQuery(params);
    return requireSuccessfulAbciQuery(adaptAbciQueryResponse(rpcResponse));
  }

  async estimateGas(tx: Tx): Promise<bigint> {
    return (await this.simulateTx(tx)).gas_used;
  }

  async simulateTx(tx: Tx): Promise<ResponseDeliverTx> {
    const abciResponse = await this.abciQuery({
      path: ".app/simulate",
      data: Tx.encode(tx).finish(),
      height: 0,
      prove: false,
    });
    const simulateResult = extractSimulateFromResponse(abciResponse);

    const resultErrorKey = simulateResult.response_base?.error?.type_url;
    if (resultErrorKey) {
      throw constructRequestError(resultErrorKey, simulateResult.response_base?.log);
    }

    return simulateResult;
  }

  async getBalance(
    address: string,
    denomination?: string,
    height?: number,
  ): Promise<number> {
    const abciResponse = await this.abciQuery({
      path: `bank/balances/${address}`,
      data: new Uint8Array(),
      height: height ? height : 0,
      prove: false,
    });

    return extractBalanceFromResponse(
      abciResponse.response.ResponseBase.Data,
      denomination ? denomination : "ugnot",
    );
  }

  async getBlock(height: number): Promise<BlockInfo> {
    const rpcResponse = await this.client.block(height);
    return adaptBlockResponse(rpcResponse);
  }

  async getBlockResult(height: number): Promise<BlockResult> {
    const rpcResponse = await this.client.blockResults(height);
    return adaptBlockResultsResponse(rpcResponse);
  }

  async getBlockNumber(): Promise<number> {
    const status = await this.getStatus();
    return parseInt(status.sync_info.latest_block_height);
  }

  async getConsensusParams(height: number): Promise<ConsensusParams> {
    const rpcResponse = await this.client.consensusParams(height);
    return adaptConsensusParamsResponse(rpcResponse);
  }

  async getGasPrice(): Promise<GasPrice | null> {
    const abciResponse = await this.abciQuery({
      path: "auth/gasprice",
      data: new Uint8Array(),
      height: 0,
      prove: false,
    });
    const data = abciResponse.response.ResponseBase.Data;
    if (!data) {
      // No minimum gas price configured on the node.
      return null;
    }

    const gasPrice = parseABCI<{
      gas: number | string
      price: string
    }>(data);
    if (!gasPrice.price) {
      return null;
    }

    const price = /^(\d+)([a-z/][a-z0-9_.:/-]{2,})$/.exec(gasPrice.price);
    const amount = Number(price?.[1]);
    const gas = Number(gasPrice.gas);
    if (!price || !Number.isSafeInteger(amount) || !Number.isSafeInteger(gas) || gas < 0) {
      throw new Error("invalid gas price response");
    }

    // A zero price or zero gas means the node charges no minimum fee.
    if (amount === 0 || gas === 0) {
      return null;
    }

    return {
      amount,
      denom: price[2],
      gas,
    };
  }

  async getNetwork(): Promise<NetworkInfo> {
    const rpcResponse = await this.client.netInfo();
    return adaptNetInfoResponse(rpcResponse);
  }

  async getAccountSequence(address: string, height?: number): Promise<number> {
    const abciResponse = await this.abciQuery({
      path: `auth/accounts/${address}`,
      data: new Uint8Array(),
      height: height ? height : 0,
      prove: false,
    });
    return extractSequenceFromResponse(abciResponse.response.ResponseBase.Data);
  }

  async getAccountNumber(address: string, height?: number): Promise<number> {
    const abciResponse = await this.abciQuery({
      path: `auth/accounts/${address}`,
      data: new Uint8Array(),
      height: height ? height : 0,
      prove: false,
    });
    return extractAccountNumberFromResponse(
      abciResponse.response.ResponseBase.Data,
    );
  }

  async getAccount(address: string, height?: number): Promise<ABCIAccount> {
    const abciResponse = await this.abciQuery({
      path: `auth/accounts/${address}`,
      data: new Uint8Array(),
      height: height ? height : 0,
      prove: false,
    });
    return extractAccountFromResponse(abciResponse.response.ResponseBase.Data);
  }

  async getStatus(): Promise<Status> {
    const rpcResponse = await this.client.status();
    return adaptStatusResponse(rpcResponse);
  }

  async getTransaction(hash: string): Promise<TxResult> {
    const hashBytes = Uint8Array.from(
      (hash.match(/.{1,2}/g) ?? []).map(byte => parseInt(byte, 16)),
    );
    const rpcResponse = await this.client.tx({
      hash: hashBytes,
    });
    return adaptTxResponse(rpcResponse);
  }

  async sendTransaction<K extends keyof BroadcastTransactionMap>(
    tx: string,
    endpoint: K,
  ): Promise<BroadcastTransactionMap[K]["result"]> {
    const txBytes = Uint8Array.from(Buffer.from(tx, "base64"));

    switch (endpoint) {
      case TransactionEndpoint.BROADCAST_TX_COMMIT:
        return this.broadcastTxCommit(txBytes);
      case TransactionEndpoint.BROADCAST_TX_SYNC:
      default:
        return this.broadcastTxSync(txBytes);
    }
  }

  private async broadcastTxSync(
    txBytes: Uint8Array,
  ): Promise<BroadcastTxSyncResult> {
    const rpcResponse = await this.client.broadcastTxSync({
      tx: txBytes,
    });
    const response = adaptBroadcastTxSyncResponse(rpcResponse);

    if (response.error) {
      const errType: string = response.error[ABCIErrorKey];
      const log: string = response.Log;

      throw constructRequestError(errType, log);
    }

    return response;
  }

  private async broadcastTxCommit(
    txBytes: Uint8Array,
  ): Promise<BroadcastTxCommitResult> {
    const rpcResponse = await this.client.broadcastTxCommit({
      tx: txBytes,
    });
    const response = adaptBroadcastTxCommitResponse(rpcResponse);

    const {
      check_tx,
      deliver_tx,
    } = response;

    if (check_tx.ResponseBase.Error) {
      const errType: string = check_tx.ResponseBase.Error[ABCIErrorKey];
      const log: string = check_tx.ResponseBase.Log;

      throw constructRequestError(errType, log);
    }

    if (deliver_tx.ResponseBase.Error) {
      const errType: string = deliver_tx.ResponseBase.Error[ABCIErrorKey];
      const log: string = deliver_tx.ResponseBase.Log;

      throw constructRequestError(errType, log);
    }

    return response;
  }

  async waitForTransaction(
    hash: string,
    fromHeight?: number,
    timeout?: number,
  ): Promise<Tx> {
    return waitForTransaction(this, hash, fromHeight, timeout);
  }
}

// Every public method on BaseTm2Provider must also be declared on Provider.
type AssertNever<T extends never> = T;
type _ProviderSurfaceIsComplete = AssertNever<
  Exclude<keyof BaseTm2Provider, keyof Provider>
>;
