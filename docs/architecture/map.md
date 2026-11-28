# SafeReceipt 架构地图

下表列出各模块的写入者和调用方。定位一笔收据需要链、注册表和收据 ID。V1 与 V2 的 ID 空间各自独立。

## 模块与依赖方向

```mermaid
flowchart TD
    Web["App、路由、表单与收据详情"] --> V1["V1 意图、风险、建单与执行核验"]
    Web --> Fleet["Fleet 查询与独立核验"]
    Web --> Wallet["钱包、语言、浏览器存储"]
    V1 --> RPC1["ReceiptRegistry 与 DemoUSD"]
    V1 --> Agent["HTTP /api/agent"]
    Agent --> Model["服务端模型调用与回退"]
    Fleet --> Registry["ActionRegistry 与 AgentIdentityRegistry"]
    Fleet --> Protocol["跨运行时的证据哈希与执行策略"]
    Fleet --> Evidence["evidenceURI 指向的原始 trace"]
    Consumer["应用、示例与命令行"] --> SDK["@safereceipt/client"]
    SDK --> Protocol
    SDK --> Registry
    SDK --> Host["HTTP /api/traces 或自选发布端"]
    Host --> Registry
    Host --> Blob["私有 Blob"]
    Scripts["仓库内运行脚本"] --> Model
    Scripts --> SDKSource["wrapper 源码"]
    SDKSource --> Protocol
```

图中 SDK 指已安装的包。打包时，`packages/client/scripts/build.mjs` 从 `wrapper/` 和 `frontend/protocol/` 复制发布所需文件。仓库脚本直接引用源码。因此打包目录中的文件必须可以离开本仓库工作。

| 修改的概念 | 权威位置与主要调用方 |
| --- | --- |
| V1 收据状态、所有者和一次性关联 | `contracts/ReceiptRegistry.sol` 规定写权限和状态过渡。浏览器的 `lib/contract.ts` 负责 ABI 调用与回执解码，`useExecutionVerifier` 与演示流程使用 `verifyExecution.ts` 核对实际交易。 |
| V1 交易意图与风险 | `intentParser.ts` 定义 APPROVE 与 BATCH_PAY 的输入，`riskEngine.ts` 按 `frontend/protocol/v1RiskRules.json` 评估六条事前规则，`liabilityNotice.ts` 生成进入摘要的责任文本。手工建单与演示消费同一组业务契约。 |
| V1 证据与建单 | 手工建单与演示调用 `fileReceipt.ts` 提交承诺并保存本地证据。`canonicalize.ts` 固定摘要的八字段顺序及排序，`storage.ts` 保存原始摘要。证明核验比较本地摘要和链上承诺，执行核验则读取链上交易及回执。 |
| V2 身份、承诺、结果 | `AgentIdentityRegistry.sol` 持有身份、所有者与撤销标记。`ActionRegistry.sol` 通过 `IAgentIdentity` 检查登记身份，并持有收据。SDK 的 `beginAction / emit / endAction` 组织提交、记录、发布和关联。 |
| V2 哈希与策略 | `frontend/protocol/` 持有 SDK 和浏览器共用的纯计算。`docs/HASHING.md` 与 `wrapper/test-vectors.json` 定义跨语言验算依据。`tracePolicy.ts` 适配浏览器的历史缺省值及展示字段。托管端保留历史 JSON 编码。tracesServer.test.ts 用真实 trace 夹具与 SDK 对照，并通过签名请求验证上传契约。 |
| 身份与证据呈现 | `lib/v2.ts` 提供 Fleet 列表、详情和独立验证，`FleetSlips.tsx` 展示链上声明和重新计算的结果。`wrapper/verify.mjs` 为 CLI 提供检查结果与退出码，检查包含 trace 的链 ID。两者给出的证据和理由见 `docs/ACCOUNTABILITY.md`。 |
| 站点与模型 API | `App.tsx` 拥有路由和全局弹窗。`lib/agentApi.ts` 经 HTTP 请求 `api/agent.ts`，浏览器仅持有短期签名。服务端验证签名、限流、校验模型响应。钱包签名由用户发起。模型供应方顺序与低层请求由 `frontend/server/` 供函数和仓库实验脚本使用。 |
| 托管 trace | `wrapper/hosted.mjs` 提供注册、发布和链接。`api/traces.ts` 的 `handle` 校验签名与链上收据，通过 `TraceDeps` 读取注册表及 Blob，返回可供 Fleet 和 CLI 获取的 JSON。 |
| 设计、文案与错误 | `index.css` 持有 Tailwind v4 主题和收据样式，`ReceiptSlip.tsx` 与 `Modal.tsx` 是共享元素。`lib/messages.ts` 的英文键约束中文词表。`walletErrors.ts` 识别钱包错误，`errors.ts` 提取通用错误信息。核验 RPC 故障、策略不符和哈希不符分别保留。 |

## 状态所有权

| 状态 | 写入者、读者与寿命 |
| --- | --- |
| 注册表、身份、收据的状态及哈希 | 合约校验调用方后写入。独立核验从指定链重读。V2 允许匿名身份。身份后来撤销和最初开收据是两个时点。 |
| V1 原始摘要与账户收据索引 | `storage.ts` 使用浏览器 localStorage。详情页、我的收据、验证、导入与导出沿用历史键。运行时关联信息不进入创建时的证明哈希。 |
| 审批历史 | `approvalHistory.ts` 按账户保存 token、spender、时间和可选金额，为重复授权与金额基线提供输入。 |
| 语言和钱包 | `i18n.ts` 管理设备语言偏好，`useWallet.ts` 订阅钱包账户和链变化。两者使用 `useSyncExternalStore` 向 React 传播更新。弹窗、表单、请求状态和演示进度归页面或组件。 |
| 短期签名与限流 | `agentApi.ts` 的签名缓存在内存中。`api/agent.ts` 与 `api/traces.ts` 各自持有实例内的请求窗口。托管上传的月额度与账户日额度根据存储清单计算。 |
| V2 待发布的 trace | SDK 客户端实例收集事件。发布成功后，托管服务按链、开单月份、filer、收据 ID 保存。相同内容可重试，已存在的不同内容返回冲突。公开 GET 以不可变缓存返回。使用自有发布端时由应用维护证据 URI。 |
| 网络配置与机密 | `deploy-v2.ts` 写部署地址清单，`wrapper/abi.mjs` 读取。`wrapper/registry.json` 提供网络和 ABI，部署脚本同时刷新前端签入的快照。Hardhat 保留各网络的环境覆盖。Fleet、托管 API 各自选择支持的链。前端构建仅打包公共数据，模型与 Blob 的环境变量由服务端读取。 |
| 诊断与回读 | SDK CLI 输出检查和退出码，浏览器呈现链查询、哈希比较和策略结果，函数返回 HTTP 状态。`storage.ts` 记录本地读写失败。服务端、浏览器和 CLI 各自掌握足够解释本次失败的上下文。 |

## 工程入口与外部副作用

| 工程或目录 | 实际入口与验证范围 |
| --- | --- |
| 根 npm 工程 | Hardhat 编译 Solidity（优化器 200 次），`test/` 在内存链覆盖 V1、身份和 V2 收据。两个 npm 锁文件分别属于根工程和前端。 |
| 前端部署根 `frontend/` | Vite 构建浏览器代码，Vercel 使用 `vercel.json` 配置 SPA 和 trace URL 重写。`vite.config.ts` 在本地把两个 API 路径接到实际 handler。Vitest 使用 happy-dom，API 测试切到 Node 并替换外部服务。 |
| 公共 SDK 和 CLI | `packages/client/index.mjs` 和 `index.d.ts` 是公开入口，`verify-cli.mjs` 是命令行。CI 在临时项目安装 tarball，严格编译调用代码，并以 Node 18 运行包中的 dry-run 示例。 |
| 部署与验收脚本 | `scripts/deploy.ts`、`deploy-direct.mjs`、`deploy-v2.ts`、`verify-blockscout.mjs` 面向部署或源码发布。`stranger-acceptance.mjs` 与 `stranger_verify.py` 配合做仓外上链和浏览器验收。CI 的合约测试显式选择 `hardhat` 网络。 |
| 仓库内实验与示例 | `wrapper/register-agents.mjs` 维护 ID 对照文件，`run-example`、`run-validation`、`run-mismatch-demo` 和三种模型运行脚本消费 wrapper。`ledger.mjs` 可向独立 Git 仓库发布证据。下载用的 Quick Start 脚本与 SDK 自带示例采用公开包接口。 |

## 如何核对依赖图

在仓库根目录运行以下命令，第二条列出来源、边的种类和目标。检查读取 Git 已跟踪及未忽略的新 JS、TS、JSX、TSX 模块。编译后仍存在的静态导入与字面量动态导入标为 `runtime`，纯类型引用标为 `type`。示例通过包名导入 SDK 时，图指向本仓包清单声明的入口。直接导入本地 JSON，或用字面量 `new URL(路径, import.meta.url)` 定位 JSON，都会产生以文件为终点的 `data` 边。

```sh
npm run check:architecture
npm run --silent check:architecture -- --edges
```

架构检查拒绝运行时循环。浏览器和协议源码只能引用前端根目录中的 `src/` 和 `protocol/` 本地代码与 JSON，协议也不能反向依赖应用，浏览器不可加载 Node 内置模块或 Blob 服务端客户端。前端 `lib/` 不得反向引用页面、组件或 hooks。测试可同时访问服务端和客户端。编译器、打包测试和 Hardhat 测试分别覆盖静态图以外的类型声明、生成文件和 Solidity 合约。外部包内部的依赖、运行时拼接的路径及链上调用通过各自的运行时契约核对。

各批验证见[治理记录](./progress.md)。跨模块的取舍和待决事项见[架构决策](./decisions.md)。
