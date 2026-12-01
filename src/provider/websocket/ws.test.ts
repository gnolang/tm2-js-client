import {
  sha256,
} from "@cosmjs/crypto";
import type {
  AbciQueryResponse,
  BlockResponse,
  BlockResultsResponse,
  BroadcastTxSyncResponse,
  ConsensusParamsResponse as RpcConsensusParamsResponse,
  NetInfoResponse as RpcNetInfoResponse,
  ResponseBase,
  StatusResponse,
} from "@gnolang/tm2-rpc";
import {
  WritableDeep,
} from "type-fest";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vitest";

import {
  accountWithFields,
  accountWithPubkey,
  damagedAccounts,
  uninitializedAccount,
  unsafeUints,
} from "../../../tests/fixtures/accounts.js";
import {
  Tx,
} from "../../proto/index.js";
import {
  TransactionEndpoint,
} from "../endpoints.js";
import {
  AccountDecodeError,
  AccountNotInitializedError,
  TM2Error,
  UnauthorizedError,
} from "../errors/index.js";
import {
  BroadcastTxSyncResult,
  ConsensusParams,
  NetworkInfo,
  Status,
} from "../types/index.js";
import {
  stringToBase64,
  uint8ArrayToBase64,
} from "../utility/index.js";
import {
  WSProvider,
} from "./ws.js";

// Helper to create an empty ResponseBase
const emptyResponseBase = (overrides?: Partial<ResponseBase>): ResponseBase => ({
  error: null,
  data: new Uint8Array(),
  events: [],
  log: "",
  info: "",
  ...overrides,
});

// Mock Tm2Client - use vi.hoisted so it's available in the hoisted vi.mock factory
const {
  mockClient,
} = vi.hoisted(() => {
  const mockClient = {
    abciQuery: vi.fn(),
    block: vi.fn(),
    blockResults: vi.fn(),
    broadcastTxSync: vi.fn(),
    broadcastTxCommit: vi.fn(),
    status: vi.fn(),
    netInfo: vi.fn(),
    consensusParams: vi.fn(),
    tx: vi.fn(),
    disconnect: vi.fn(),
  };
  return {
    mockClient,
  };
});

vi.mock("@gnolang/tm2-rpc", () => ({
  Tm2Client: {
    connect: vi.fn().mockResolvedValue(mockClient),
  },
}));

const mockURL = "ws://localhost:8545";

describe("WS Provider", () => {
  let wsProvider: WSProvider;

  beforeEach(async () => {
    vi.clearAllMocks();
    wsProvider = await WSProvider.create(mockURL);
  });

  afterEach(() => {
    wsProvider.closeConnection();
  });

  test("estimateGas", async () => {
    const tx = Tx.fromJSON({
      signatures: [],
      fee: {
        gasFee: "",
        gasWanted: 0n,
      },
      messages: [],
      memo: "",
    });
    const expectedEstimation = 44900n;

    const mockAbciResponse: AbciQueryResponse = {
      responseBase: emptyResponseBase(),
      key: new Uint8Array(),
      value: Buffer.from(
        "CiMiIW1zZzowLHN1Y2Nlc3M6dHJ1ZSxsb2c6LGV2ZW50czpbXRCAiXoYyL0F",
        "base64",
      ),
      height: 0,
    };

    vi.mocked(mockClient.abciQuery).mockResolvedValue(mockAbciResponse);

    const estimation = await wsProvider.estimateGas(tx);
    expect(mockClient.abciQuery).toHaveBeenCalledWith({
      path: ".app/simulate",
      data: Tx.encode(tx).finish(),
      height: 0,
      prove: false,
    });
    expect(estimation).toEqual(expectedEstimation);
  });

  test("getNetwork", async () => {
    const mockRpcInfo: RpcNetInfoResponse = {
      listening: false,
      listeners: [],
      nPeers: 0,
      peers: [],
    };

    vi.mocked(mockClient.netInfo).mockResolvedValue(mockRpcInfo);

    const info: NetworkInfo = await wsProvider.getNetwork();
    expect(info.listening).toBe(false);
    expect(info.n_peers).toBe("0");
  });

  test("getStatus", async () => {
    const mockRpcResponse: StatusResponse = {
      nodeInfo: {
        listenAddr: "",
        network: "",
        version: "",
        software: "",
        channels: [],
        moniker: "",
        other: new Map(),
        versionSet: [],
      },
      syncInfo: {
        latestBlockHash: new Uint8Array(),
        latestAppHash: new Uint8Array(),
        latestBlockHeight: 0,
        latestBlockTime: new Date(),
        catchingUp: false,
      },
      validatorInfo: {
        address: new Uint8Array([0x01, 0x02]),
        votingPower: 0n,
      },
    };

    vi.mocked(mockClient.status).mockResolvedValue(mockRpcResponse);

    const status: Status = await wsProvider.getStatus();
    expect(status.validator_info.address).toBe("0102");
  });

  test("getConsensusParams", async () => {
    const mockRpcResponse: RpcConsensusParamsResponse = {
      blockHeight: 1,
      consensusParams: {
        block: {
          maxTxBytes: 1000,
          maxDataBytes: 2000,
          maxBlockBytes: 3000,
          maxGas: 4000,
          timeIotaMs: 100,
        },
        validator: {
          pubKeyTypeUrls: [],
        },
      },
    };

    vi.mocked(mockClient.consensusParams).mockResolvedValue(mockRpcResponse);

    const params: ConsensusParams = await wsProvider.getConsensusParams(1);
    expect(params.block_height).toBe("1");
  });

  describe("account queries", () => {
    const mockAccountResponse = (data: string) => {
      vi.mocked(mockClient.abciQuery).mockResolvedValue({
        responseBase: emptyResponseBase({
          data: Buffer.from(data),
        }),
        key: new Uint8Array(),
        value: new Uint8Array(),
        height: 0,
      });
    };

    test("reads an initialized account", async () => {
      mockAccountResponse(accountWithPubkey);

      await expect(wsProvider.getAccountSequence("address")).resolves.toBe(3);
      await expect(wsProvider.getAccountNumber("address")).resolves.toBe(7);
      await expect(wsProvider.getAccount("address")).resolves.toStrictEqual(JSON.parse(accountWithPubkey));
    });

    test("identifies an uninitialized account", async () => {
      mockAccountResponse(uninitializedAccount);

      await expect(wsProvider.getAccountSequence("address")).resolves.toBe(0);
      await expect(wsProvider.getAccountNumber("address")).rejects.toBeInstanceOf(AccountNotInitializedError);
      await expect(wsProvider.getAccount("address")).rejects.toBeInstanceOf(AccountNotInitializedError);
    });

    test.each(unsafeUints)("rejects an unsafe account number and sequence %s but still exposes it via getAccount", async (value) => {
      mockAccountResponse(accountWithFields(value, value));

      await expect(wsProvider.getAccountSequence("address")).rejects.toBeInstanceOf(AccountDecodeError);
      await expect(wsProvider.getAccountNumber("address")).rejects.toBeInstanceOf(AccountDecodeError);
      await expect(wsProvider.getAccount("address")).resolves.toMatchObject({
        BaseAccount: {
          account_number: value,
          sequence: value,
        },
      });
    });

    test("identifies an account decode failure", async () => {
      mockAccountResponse(damagedAccounts[0]);

      await expect(wsProvider.getAccountSequence("address")).rejects.toBeInstanceOf(AccountDecodeError);
      await expect(wsProvider.getAccountNumber("address")).rejects.toBeInstanceOf(AccountDecodeError);
      await expect(wsProvider.getAccount("address")).rejects.toBeInstanceOf(AccountDecodeError);
    });
  });

  describe("getBalance", () => {
    const denomination = "atom";
    test.each([["\"5gnot,100atom\"", 100], ["\"5universe\"", 0], ["\"\"", 0]])("case %#", async (existing, expected) => {
      const dataBytes = Buffer.from(stringToBase64(existing as string), "base64");

      const mockRpcResponse: AbciQueryResponse = {
        responseBase: emptyResponseBase({
          data: dataBytes,
        }),
        key: new Uint8Array(),
        value: new Uint8Array(),
        height: 0,
      };

      vi.mocked(mockClient.abciQuery).mockResolvedValue(mockRpcResponse);

      const balance: number = await wsProvider.getBalance(
        "address",
        denomination,
      );
      expect(balance).toBe(expected);
    });
  });

  test("getBlockNumber", async () => {
    const expectedBlockNumber = 10;
    const mockRpcResponse: StatusResponse = {
      nodeInfo: {
        listenAddr: "",
        network: "",
        version: "",
        software: "",
        channels: [],
        moniker: "",
        other: new Map(),
        versionSet: [],
      },
      syncInfo: {
        latestBlockHash: new Uint8Array(),
        latestAppHash: new Uint8Array(),
        latestBlockHeight: expectedBlockNumber,
        latestBlockTime: new Date(),
        catchingUp: false,
      },
      validatorInfo: {
        address: new Uint8Array(),
        votingPower: 0n,
      },
    };

    vi.mocked(mockClient.status).mockResolvedValue(mockRpcResponse);

    const blockNumber: number = await wsProvider.getBlockNumber();
    expect(blockNumber).toBe(expectedBlockNumber);
  });

  describe("sendTransaction", () => {
    const mockError = "/std.UnauthorizedError";
    const mockLog = "random error message";

    test("broadcastTxSync - success", async () => {
      const mockRpcResponse: BroadcastTxSyncResponse = {
        hash: new Uint8Array([0x68, 0x61, 0x73, 0x68]),
        error: null,
        data: new Uint8Array(),
        log: "",
      };

      vi.mocked(mockClient.broadcastTxSync).mockResolvedValue(mockRpcResponse);

      const result: BroadcastTxSyncResult = await wsProvider.sendTransaction(
        "encoded tx",
        TransactionEndpoint.BROADCAST_TX_SYNC,
      );

      expect(result.error).toBeNull();
    });

    test("broadcastTxSync - error", async () => {
      const mockRpcResponse: BroadcastTxSyncResponse = {
        hash: new Uint8Array(),
        error: {
          "@type": mockError,
        },
        data: new Uint8Array(),
        log: mockLog,
      };

      vi.mocked(mockClient.broadcastTxSync).mockResolvedValue(mockRpcResponse);

      try {
        await wsProvider.sendTransaction(
          "encoded tx",
          TransactionEndpoint.BROADCAST_TX_SYNC,
        );
        throw new Error("expected error");
      }
      catch (e) {
        expect(e).toBeInstanceOf(UnauthorizedError);
        expect((e as TM2Error).log).toBe(mockLog);
      }
    });
  });

  test("getBlock", async () => {
    const makeEmptyBlock = (height: number): BlockResponse => ({
      blockMeta: {
        blockId: {
          hash: new Uint8Array(),
          parts: {
            total: 0n,
            hash: new Uint8Array(),
          },
        },
        header: {
          version: "",
          chainId: "",
          height,
          time: new Date(),
          numTxs: 0n,
          totalTxs: 0n,
          appVersion: "",
          lastBlockId: null,
          lastCommitHash: new Uint8Array(),
          dataHash: new Uint8Array(),
          validatorsHash: new Uint8Array(),
          consensusHash: new Uint8Array(),
          appHash: new Uint8Array(),
          lastResultsHash: new Uint8Array(),
          proposerAddress: "",
          nextValidatorsHash: new Uint8Array(),
        },
      },
      block: {
        header: {
          version: "",
          chainId: "",
          height,
          time: new Date(),
          numTxs: 0n,
          totalTxs: 0n,
          appVersion: "",
          lastBlockId: null,
          lastCommitHash: new Uint8Array(),
          dataHash: new Uint8Array(),
          validatorsHash: new Uint8Array(),
          consensusHash: new Uint8Array(),
          appHash: new Uint8Array(),
          lastResultsHash: new Uint8Array(),
          proposerAddress: "",
          nextValidatorsHash: new Uint8Array(),
        },
        txs: [],
        lastCommit: null,
        evidence: [],
      },
    });

    vi.mocked(mockClient.block).mockResolvedValue(makeEmptyBlock(0));

    const result = await wsProvider.getBlock(0);
    expect(result.block.header.height).toBe("0");
  });

  test("getBlockResult", async () => {
    const mockRpcResult: BlockResultsResponse = {
      height: 1,
      results: {
        deliverTx: [],
        beginBlock: {
          responseBase: emptyResponseBase(),
        },
        endBlock: {
          responseBase: emptyResponseBase(),
          validatorUpdates: null,
          consensusParams: null,
          events: null,
        },
      },
    };

    vi.mocked(mockClient.blockResults).mockResolvedValue(mockRpcResult);

    const result = await wsProvider.getBlockResult(0);
    expect(result.height).toBe("1");
  });

  test("waitForTransaction", async () => {
    const tx: Tx = {
      messages: [],
      signatures: [],
      memo: "tx memo",
    };

    const encodedTx = Tx.encode(tx).finish();
    const txHash = sha256(encodedTx);

    const latestBlock = 5;
    const startBlock = latestBlock - 2;

    const mockStatusResponse: StatusResponse = {
      nodeInfo: {
        listenAddr: "",
        network: "",
        version: "",
        software: "",
        channels: [],
        moniker: "",
        other: new Map(),
        versionSet: [],
      },
      syncInfo: {
        latestBlockHash: new Uint8Array(),
        latestAppHash: new Uint8Array(),
        latestBlockHeight: latestBlock,
        latestBlockTime: new Date(),
        catchingUp: false,
      },
      validatorInfo: {
        address: new Uint8Array(),
        votingPower: 0n,
      },
    };

    vi.mocked(mockClient.status).mockResolvedValue(mockStatusResponse);

    const makeEmptyBlock = (height: number): WritableDeep<BlockResponse> => ({
      blockMeta: {
        blockId: {
          hash: new Uint8Array(),
          parts: {
            total: 0n,
            hash: new Uint8Array(),
          },
        },
        header: {
          version: "",
          chainId: "",
          height,
          time: new Date(),
          numTxs: 0n,
          totalTxs: 0n,
          appVersion: "",
          lastBlockId: null,
          lastCommitHash: new Uint8Array(),
          dataHash: new Uint8Array(),
          validatorsHash: new Uint8Array(),
          consensusHash: new Uint8Array(),
          appHash: new Uint8Array(),
          lastResultsHash: new Uint8Array(),
          proposerAddress: "",
          nextValidatorsHash: new Uint8Array(),
        },
      },
      block: {
        header: {
          version: "",
          chainId: "",
          height,
          time: new Date(),
          numTxs: 0n,
          totalTxs: 0n,
          appVersion: "",
          lastBlockId: null,
          lastCommitHash: new Uint8Array(),
          dataHash: new Uint8Array(),
          validatorsHash: new Uint8Array(),
          consensusHash: new Uint8Array(),
          appHash: new Uint8Array(),
          lastResultsHash: new Uint8Array(),
          proposerAddress: "",
          nextValidatorsHash: new Uint8Array(),
        },
        txs: [],
        lastCommit: null,
        evidence: [],
      },
    });

    const filledBlock = makeEmptyBlock(latestBlock);
    filledBlock.block.txs = [encodedTx];

    vi.mocked(mockClient.block).mockImplementation(async (height?: number) => {
      if (height === latestBlock) return filledBlock;
      return makeEmptyBlock(height ?? 0);
    });

    const receivedTx: Tx = await wsProvider.waitForTransaction(
      uint8ArrayToBase64(txHash),
      startBlock,
    );
    expect(receivedTx).toEqual(tx);
  });
});
