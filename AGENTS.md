# iClaim（原随手报账）代理工作规则

本文件是本仓库的开发工作指南；委派规则见同目录 [DELEGATION.md](DELEGATION.md)。两份文件均为项目内独立文件，不依赖外部全局策略、符号链接或某位开发者的机器路径。

架构基线：2026-10-11 的仓库源码。后续功能、格式或工具链发生变化时，同步维护对应说明。本文区分当前实现与开发约束，不把当前限制当成永远不能改变的需求。

## 1. 产品目标与需求来源

随手报账是本地票据整理与报账工具，界面可在中文和英式英语之间切换，支持 Android 手机和 Windows 电脑。核心流程是：

```text
选择费用种类 → 拍照或导入原件 → 获取识别候选信息
→ 人工核对与保存 → 日历/列表管理
→ 选择费用种类 → 日期范围 → 勾选发票 → 合并 PDF + Excel
```

- 设置里可选语言（中文 / 英式英语）和货币（英镑 GBP / 欧元 EUR / 人民币 CNY），持久保存。每张发票记录自己的货币，不做汇率换算，也不产生跨货币的合计。五类费用为市内交通（地铁）、市外交通、出差餐补、办公用品、客户招待。
- 保存原始图片/PDF，并让导出明细与原件页码对应；识别结果必须可修改。
- 日历独立标记出差、办公、休假，分别使用绿色、红色、蓝色，同时显示文字。
- 两端各自存储，无账号、服务器、云同步或多人协作；票据识别在本机执行。
- 出差餐补按票据记录，不自动生成无票补贴。餐补按“出差国家的每日标准 × 连续出差天数”累计额度，单日可超；超过整段额度只提示，不阻止保存或导出。
- 用户已确认（2026-11-07）：标记出差时选择国家和天数。英国每天 £50（按英镑）；其他国家用《财务报销流程指南》“差旅报销申请-5”页 Hanshow 差旅费用标准里欧洲大区的“餐补（人天）”，全部按欧元（该页英国为 60 EUR，但按用户要求忽略，仍用 £50）。国家与标准写在 `parser.js` 的 `TRIP_COUNTRIES`，改动必须有新的来源。
- 市内交通每月 £150 只对英镑适用：设置选欧元或人民币时不显示，选英镑时只统计英镑发票。

用户的明确需求决定目标行为；源码和测试说明当前行为；[README.md](README.md) 与 [desktop/README.md](desktop/README.md) 提供使用说明，[docs/CHANGELOG.md](docs/CHANGELOG.md) 记录改动与测试，[docs/history/](docs/history/) 保存旧版说明和验证记录。发现相互冲突时指出具体位置，并向用户确认影响需求的部分。不要通过猜测新增报销规则、汇率、类别、同步协议或验收结论。

需求含糊、输入缺失或存在多种影响结果的解释时，直接向用户提出具体问题，说明差异；等待期间继续不依赖答案的工作。例行内部实现选择由主代理处理，不要求用户逐步批准已授权的工作。

## 2. 架构与文件职责

| 层次 | 主要文件 | 职责 |
| --- | --- | --- |
| Android 界面 | `app/src/main/assets/index.html`、`app.js`、`style.css`、`appearance.css`、`archive-mobile.js`、`archive-ui.js`、`calendar-budgets.js` | 原生 WebView 内的日历、批量逐张草稿核对、内置原件预览、发票管理和导出选择；无 `Native` 时切换为模拟预览 |
| Android 桥接 | `app/src/main/java/com/asher/baozhang/MainActivity.java` | WebViewAssetLoader、本地 `Native` 桥、单线程后台任务、系统相机/文件选择器、草稿与剩余批次持久化、原件预览事件、分享和文件夹保存 |
| Android 附件/OCR | 同目录 `Documents.java` | 复制原件、大小/页数/路径校验、SHA-256、EXIF 旋转、PDF 渲染、内置 ML Kit 拉丁文/中文 OCR |
| Android 批次 | 同目录 `BatchQueue.java` | 不可变逐张队列步骤；MainActivity 将当前进度、未处理原件与稳定 pendingId 保存在草稿中 |
| Android 存储 | 同目录 `ReceiptStore.java` | SQLite 发票和日历表、字段校验、确认保存、事务 |
| Android 导出 | 同目录 `ExportService.java`、`XlsxWriter.java` | 栅格化合并 PDF、手写 OOXML Excel、原件 ZIP 备份 |
| Windows 主进程 | `desktop/main.cjs` | Electron 生命周期、受限 IPC、串行存储操作、文件对话框、本地 Tesseract OCR、运行时 HTTP/HTTPS 拦截 |
| Windows 桥接 | `desktop/preload.cjs` | 通过 `contextBridge` 暴露限定的 `Desktop` API，提供文件选择、读写、OCR、导出与备份恢复 |
| Windows 服务 | `desktop/service.cjs` | JSON 存储和原件目录、批量导入、去重、状态转换、PDF/Excel 导出、备份恢复 |
| Windows 界面 | `desktop/ui/app.src.js`、`index.html`、`style.css`、`appearance.css`、`archive-ui.js`、`calendar-budgets.js` | 批量工作台、逐张编辑、PDF.js 预览/文本读取/栅格化、批量识别队列、日历和导出 |
| 票据解析 | `app/src/main/assets/parser.js`、`desktop/parser.cjs` | 日期/金额/商家候选值、警告、分币转换、货币格式与按币种合计、类别和筛选；两份必须相同（`tests/parser-sync.test.cjs` 检查） |
| 语言 | `app/src/main/assets/i18n.js`、`desktop/i18n.cjs` | 以中文原文为键的英式英语对照表、带值消息的 `PATTERNS`、日期格式、页面固定文字翻译；两份必须相同。`tests/i18n.test.cjs` 扫描界面、服务、Java 和页面，任何没有英文的中文文案都会失败 |
| 识别与裁剪 | `receipt-ocr.js`（Android assets 与 desktop 各一份，内容相同）、`app/src/main/assets/scan.js`、`scan-core.js`、`scan-worker.js`、`desktop/ui/recognition.js`、`desktop/ocr-worker.cjs` | 离线 PP-OCRv6 文字检测识别、按文字区域自动裁剪与透视矫正、方向校正；整页只检测一次（缩小图），文字从原图像素读取，逐行识别。Windows 用 onnxruntime-node（CPU 多线程，最多 8 线程），无法加载时退回 onnxruntime-web WASM；Android 用 WASM，`rec-tiny.onnx` 读全部文字，只有把握不足 0.95 的行再用 `rec.onnx` 复读；Android 先展示 ML Kit 结果，再融合精细识别结果。scan.js 串行调度并保护手填字段，scan-worker.js 在后台解码，scan-core.js 供后台和兼容路径共用。Windows 由 recognition.js 准备图片与 PDF，主进程调度 PP-OCR，失败时回退 Tesseract |
| 构建与分发 | Gradle 文件、`Build-Windows.ps1`、`build.cmd`、`desktop/tools/`、`.github/workflows/`、`tools/` | Android 工具链/签名/对齐检查；桌面 OCR 模型准备、前端打包和 EXE；GitHub 发布脚本 |

界面负责交互和预览，原生桥与服务负责持久化、文件访问和业务校验。修改桥接接口时，同时检查调用方、桥、实现和测试。导出资格不能只靠前端勾选状态保证。

Windows PDF 识别先读前 3 页的文本层；某页有效文字不足 35 字符时再渲染并 OCR。Android 则将前 3 页渲染后交给 ML Kit。两端均导出全部选中附件页面，不把 OCR 页数限制应用到导出。

两份解析器没有自动同步生成步骤。改动公共解析规则或类别时同步检查两份文件及 Java 类别校验；仅一端需要的差异必须注明原因并增加相应验证。不要误称两端共享同一个运行时模块。

## 3. 数据模型与平台差异

| 项目 | Android | Windows |
| --- | --- | --- |
| 当前版本 | `app/build.gradle`：1.0.0，versionCode 11 | `desktop/package.json`：1.0.0 |
| 平台基线 | 最低 API 26，编译/目标 API 36；arm64-v8a、x86_64 | Windows 10/11 x64，Electron NSIS 安装版（当前用户）与文件夹 ZIP；0.3.1 及以前为 portable EXE |
| 持久化 | 应用私有目录中的 `receipts.db`、`documents/`、`draft.json` | `app.getPath('userData')/data/receipts.json`、`documents/` |
| 元数据格式 | SQLite 版本 3（v1→v2 加归档/回收站列，v2→v3 给 `days` 加 `country`，旧出差日为空即英国）；每条记录有 `currency`、`ocr`、`documents[]`；语言和货币设置在 Activity 的 SharedPreferences | JSON `{version:1,receipts:[],days:{},tripCountries:{},settings:{language,currency}}`；`tripCountries` 只记出差日的国家代码，缺失即英国；记录有 `currency`、`blob`、`sha256`、`ocrText`、`status`、`confirmed` |
| 待核对数据 | 当前草稿与待处理原件队列持久化在 draft.json；SQLite 只接收已确认票据 | 导入即存储，状态为 `pending/review/confirmed/failed`，可保存未确认修改 |
| 附件组织 | 一张票据 1–30 个附件，可追加多页原件；从多页 PDF 拆出的票据共用同一个文件，附件用 `firstPage`（从 0 起）和 `pages` 记录自己的页 | 一个导入文件对应一张票据；多页 PDF 由用户选择整份一张，或按页拆成多条记录（每条是只含自己页面的 PDF） |
| 重复原件 | SHA-256 检测并提示，用户决定是否保留 | 导入/恢复按原件 SHA-256 跳过重复 |
| PDF 合并 | 渲染为可视图像页，不保留可搜索文本、表单、链接或数字签名 | pdf-lib 复制 PDF 页面，图片嵌入；不能承诺合并文档保留原数字签名有效性 |
| 限制 | 单附件 50 MB，批量最多 30 文件/250 MB；单 PDF 1–200 页，一次导出最多 200 页 | 单文件 50 MB，每批 1–100 个文件，一次导出最多 300 页，备份总量最多 250 MB |
| ZIP 备份 | `receipts.json` 使用 `schemaVersion:1`，附 `documents/`；含已保存票据和日历，不包含独立草稿；当前无一键恢复 | `receipts.json` 使用 `version:1`，附 `documents/`；支持合并恢复并跳过重复原件，不覆盖已有日历标记 |

两端数据结构和备份不直接互通；不能因为都叫 `receipts.json` 就混用。

货币与语言规则（用户已确认）：

- 支持英镑、欧元和人民币（用户 2026-12-29 要求增加），不做汇率换算。`currency` 缺失的旧记录一律视为 GBP；SQLite 无需升级版本（列一直存在且旧值都是 GBP），Windows JSON 只增加字段，`version` 保持 1，单纯加载不重写文件。
- 已确认/已保存的发票保留自己的货币，切换设置不改动它们；Windows 未确认发票和 Android 新草稿跟随设置。编辑表单可改单张发票的货币，改后取消核对勾选，并按新货币重新生成金额候选，已填写的金额不覆盖。
- OCR 以用户选择为准。欧元模式额外识别 `1.234,56`、`1 234,56` 和德/法/意/荷/西语的合计、税、付款、找零用词；英镑模式完全不启用这些规则。同时标有两种货币时只取所选货币；只标有另一种货币时金额照常作候选，不换算，并提示核对。欧洲语言的月份名日期尚未支持。
- 人民币模式用独立的 `yuanCandidates` 和 `chineseMerchants`，不影响英镑、欧元规则：实付 / 实收 / 价税合计优先于应付 / 合计；实收减找零得到实付；大写金额与小写核对，不一致时留空；`¥35`、`35.5元` 可识别，没有标记的整数不当作金额（实付 / 应付等标签后的除外）；票据其他金额有角分时，整数金额只作候选。发票商家取销售方，不取购买方。两位年份按年/月/日理解并提示。中文日期在三种货币下都识别，没有年份的只作候选。
- 中国出差（用户已确认 2026-12-29）：`TRIP_COUNTRIES` 的 `CN` 按人民币记录，`dailyMinor` 为 0 表示暂未设置每日餐补标准，只显示累计金额，不提示剩余或超额；有标准后改这个数即可。
- 人民币只给中国出差用（用户已确认）：发票日期落在其他国家出差日时，选人民币会提示“汇率功能还未上线”并改回当地货币，金额不换算、取消核对勾选；`ReceiptStore` 和 `service.cjs` 保存时再次拒绝。未标记出差的日期、办公和休假不限制。之后才标记出差的已保存人民币发票不会被改动，只在再次保存时提示。
- 合计按币种分开显示（`£10.00 + €5.00 + ¥35.00`）。一次导出可以混合货币：Excel 每行有货币列，金额格式带对应符号，每种货币单独合计，不产生混合总额。
- 中文是默认语言和存储用语：类别、警告等仍以中文保存，显示时才翻译，所以切换语言不改数据。商家、备注等用户内容不翻译。导出文件名、工作表名、表头和类别跟随语言；导出的日期保持 `YYYY-MM-DD`。英文界面新增文案必须是自然的英式英语，并加入 `i18n.js` 后复制到 `desktop/i18n.cjs`。
- 备份恢复保留每张发票的货币，缺失按 GBP，无效值拒绝；恢复不覆盖本机设置。

出差国家规则（用户已确认）：

- 日历标记“出差”时选国家（默认英国）和天数，天数与结束日期互相联动；Windows 当天快捷“出差”按钮沿用当天或前一天的国家，否则英国。办公、休假、清除会去掉国家。
- 连续出差日按国家分段：换国家就是新的一段，各段用各自国家的每日标准和货币。一段里只统计与该国货币相同的已确认餐补；其他货币的餐补不计入、不换算，只提示数量。
- 发票日期落在出差日时，货币自动改为该国货币（编辑时改日期、点日期候选、首次识别、Windows 识别服务都会跟随），用户之后仍可手动改回。改成与出差国不同的货币时，编辑预览提示这张不计入。
- 餐补额度卡片不再受“设置选欧元”影响，始终按出差国家显示；市内交通月度额度仍只在设置为英镑时显示。
- 瑞士、波兰、捷克、匈牙利、瑞典、丹麦、挪威、冰岛、塞尔维亚、罗马尼亚、俄罗斯、南非、以色列等地不用欧元，但公司标准以欧元给出，所以按欧元计算；当地货币（CHF、PLN 等）的发票本应用不支持。

以下是必须保持的业务约束，除非用户明确要求改变：

- `amountMinor` 为正整数分币；金额输入最多两位小数，按分币汇总，避免浮点累加。零金额、退款/负金额目前不支持。
- 费用日期使用有效的 `YYYY-MM-DD`。英国数字日期按日/月/年解析并提示歧义；无法识别的票据日期保持空白，不能用今天自动填充。日历初始显示今天与票据日期自动填充是不同概念。
- 日期格式匹配支持空格、英文月份/序数、全角字符和限定 OCR 修正；两位年份按 20xx 提供候选并提示。优先消费/交易日期，不能自动把到期日当作费用日期；同等级的多个不同日期留空供用户选择。两端显示可点击日期候选，保留手工输入，不能把日期中的 `09.10` 当作金额。
- 日期、金额、商家和类别由用户核对；所在地手工填写。OCR 只提供候选值，不自动确认，不覆盖已有人工填写的非空字段。
- Windows 的 `confirmed` 与 `status` 要一致；Android 的确认校验在保存入库时执行。导出只纳入已经核对的有效票据。
- 导出先选择一个类别，再选包含两端日期的范围和具体票据；原生侧重新检查记录存在、类别和日期。按日期升序、同日按 ID 排序，PDF 页序和 Excel 明细一致。除市内交通按所选范围的月份命名外，文件名采用界面选择的日期范围和类别：`起日至止日_费用类别报账_发票合集.pdf` / `_明细汇总.xlsx`（英文：`起日_to_止日_Travel_Subsistence_Receipts.pdf` / `_Summary.xlsx`，市内交通如 `October_2026_Local_Travel_Receipts.pdf`），不能改用勾选票据的实际最早/最晚日期。
- 餐补编辑按国家显示快捷商家按钮（用户已审批，`parser.js` 的 `COUNTRY_MERCHANTS`，每国最多 5 个；英国固定为 Tesco、麦当劳、Sainsbury's、ASDA、Costco；冰岛和俄罗斯没有麦当劳），同时保留其他商家自由输入。国家取发票日期所在的出差国家；不在出差日时英镑为英国、人民币为中国，欧元由用户选并在本机记住。编辑页可手动换国家，只换按钮，不改货币、日历和核对状态。快捷按钮只修改当前表单商家；保存时沿用原有确认与持久化流程。
- 设置里可按国家添加、删除商家按钮（自带的也能删，可恢复）。只保存与自带清单的差异 `{国家:{add,hide}}`，更新自带清单不会覆盖用户的改动：Android 在 SharedPreferences 的 `merchants`，Windows 在 `receipts.json` 顶层的 `merchants`。保存走独立的 `setMerchants`，不能并入 `setSettings`（后者会改草稿或未确认发票的货币）。两台设备不同步，恢复备份也不改动本机清单。自己添加的商家只是按钮，不参与识别。
- Excel 不得导出所在地/地址列；本机原有所在地字段仍保留。删除列时同步调整金额、页码、筛选范围和列宽。Excel 至少包含发票明细与分类汇总，金额为数字；商家、备注等内容为文本，不能解释为公式。两端明细列不同，不能未经需求依据强制统一。
- 原件保持完整；删除、放弃草稿、失败回滚只清理相应文件。Android 清理附件要检查其他记录是否引用，避免误删仍被使用的原件。
- 日历 `business/office/holiday` 与票据类别相互独立；空类型用于清除标记。修改日期范围逻辑时保留跨月、跨年和闰日正确性。
- 额度按日历中相邻的 `business` 日期分段，办公、休假和未标记日期会中断。跨月/跨年不中断；只统计整段已确认餐补，不纳入其他四类费用或未确认记录。导出筛选不缩小整段额度核对范围；编辑预览替换原记录，不能重复计入。未标记出差的餐补显示未计算提示，不擅自推定出差天数。
- 用户确认：低于整段餐补额度时一律提示未使用金额，不设置接近上限或低使用比例阈值。例如额度 £250、已用 £240，提示还有 £10 未使用。日历、编辑预览、导出及确认保存提示分别反映当前/预计合计；等于额度显示已用满，超过额度显示超额，不自动补消费或阻止操作。
- 手机重复检查优先比较附件 SHA-256；日期、商家、金额相同只作为疑似重复。展示已有记录并在保存前确认，允许用户保留；编辑当前记录排除自身，草稿内同文件重复附件另作提示，不自动删除原件。

## 4. 安全、存储与兼容性

- 保持运行时离线：Android 移除联网权限并限制 WebView 网络；Windows 使用打包模型并拦截 HTTP/HTTPS。构建时下载依赖/模型与票据运行时联网是不同边界。
- 保持 Android 本地来源限制、禁用任意文件/内容访问、受限 FileProvider；保持 Electron 的 `contextIsolation`、sandbox、关闭 `nodeIntegration`、IPC 来源校验、禁止任意导航和新窗口。
- 用户/OCR/文件名文本必须按所在上下文转义。附件路径和恢复包名称要校验，不允许通过票据字段读取或写入任意文件。
- Windows 保持写临时文件、同步后替换和旧文件备份；导入/恢复失败不得留下已发布的部分元数据。SQLite 和草稿格式变更要设计兼容/迁移路径，不能静默清空旧数据。
- 备份恢复须检查结构、体积、附件存在、SHA-256、金额、日期、类别，校验完成再提交；不要直接信任 ZIP 内的元数据。
- 修改批量识别时保持串行队列、停止后续识别、保存人工修改和退出提示；修改 Android 生命周期时检查相机返回、进程重启和草稿恢复。
- 修改页面限制、资源解码或导出时评估内存和失败清理；不要用移除上限掩盖大文件问题。

## 5. 开发流程与范围控制

1. 定位实际仓库根目录，阅读相关代码、README、测试和配置；检查已有修改。没有 Git 元数据的源码包也可工作，但不能声称创建了提交或 PR。
2. 明确目标、涉及平台、数据影响和验收方式。需求歧义直接询问用户；架构、格式、跨端行为的未知项不能用默认猜测代替。
3. 在授权范围内实现最小完整变更。文档修改不顺带重构业务；平台专有需求不自动扩展到另一端。公共规则则必须评估两端。
4. 修改源码入口，不直接修生成的 `desktop/ui/app.js`。需要时通过构建脚本再生成。
5. 完成与变更相称的验证，核对最终差异；说明修改内容、原因、实际测试结果和未验收范围。

明确需求中的产品边界变化可以实施；如果用户只提出局部需求，而实现需要引入云服务、多币种、跨端恢复、无票补贴或改变确认规则，先就该变化向用户澄清。普通可逆修改不设置额外的“计划后必须停下审批”步骤。

## 6. 验证命令与证据边界

下面的根目录命令从仓库根运行；桌面命令从 `desktop/` 运行。先检查依赖是否存在，缺失时准确报告或在授权范围内安装，不把未运行当作通过。

| 变更类型 | 适用检查 | 可以证明的范围 |
| --- | --- | --- |
| 解析/筛选/金额 | `node --test tests/parser.test.cjs tests/parser-sync.test.cjs` | 规则提取、日期/金额校验、币种规则、各国出差额度和筛选；当前测试直接加载 Android 解析器 |
| 人民币 / 中文日期 | `node --test tests/cny.test.cjs`；Android `node tests/settings.test.cjs`；Windows `npm run test:settings`（真实 OCR 与电子发票 PDF） | 金额、日期、商家规则、出差与额度、候选提示；测试票据均为合成，不代表真实票据的准确率 |
| 各国商家按钮 | `node --test tests/merchants.test.cjs`；Android `node tests/merchants-ui.test.cjs`；Windows `node tests/merchants-ui.test.cjs`（桌面目录，先 `npm run build`） | 各国清单、增删和恢复、国家切换、重启保留；均为浏览器模拟，Windows 的真实存储由 `npm test` 和 `npm run test:settings` 覆盖 |
| 出差国家 | Android `node tests/trips.test.cjs`；Windows `node tests/trips-ui.test.cjs`（桌面目录，先 `npm run build`） | 选国家/天数、欧元额度、货币跟随出差日、分段与英文显示；均为浏览器模拟，不含原生存储 |
| 多页 PDF 拆分 | Android `node tests/pdf-split.test.cjs`（模拟桥接）与 `PdfSplitTest`；Windows `npm test`、`npm run build` 后 `npm run test:split` | 拆分、合并相邻页、整份、跳过、重启续接；Windows 为真实 Electron 与 OCR，Android 的 ML Kit 和文件选择器仍需设备验证 |
| 语言/文案 | `node --test tests/i18n.test.cjs`；Android 另跑 `node tests/settings.test.cjs`；Windows 另跑 `npm run test:settings` | 中文文案都有英文、占位符一致、没有美式拼写；不能代替人工审阅英文是否自然 |
| Android 前端 | `node --check app/src/main/assets/app.js`；有 Playwright/浏览器时 `node tests/ui.test.cjs` | 语法和浏览器模拟交互/布局；不执行原生桥、ML Kit、SQLite 或真实导出 |
| Android Java/构建 | 已配置 JDK/SDK/Gradle 时 `gradle --no-daemon testDebugUnitTest lintRelease assembleRelease` | Java 单测、lint、编译/打包；不等于设备验收 |
| Android 发布 | `apksigner verify --verbose <apk>`；`zipalign -c -P 16 4 <apk>`；`python tools/check-apk-alignment.py <apk>` | 签名、16 KB ZIP 与 ELF LOAD 对齐；仍需设备 OCR 与完整流程测试 |
| Windows 服务 | 在桌面依赖可用时 `npm test` | 存储、导入/去重、人工修改、设置与旧数据兼容、混币导出、导出页码/金额、备份恢复和校验 |
| Windows 浏览器界面 | `npm run build` 后 `npm run test:ui` | 餐补商家选择/自由填写、确认勾选与导出文件名显示；使用模拟 Desktop 接口，不验证 Electron/OCR |
| Windows 界面/OCR | `npm run build` 后 `npm run smoke` | Electron 中合成票据的真实 OCR、批量导入、修改、PDF/Excel、日历和持久化 |
| Windows 打包 | `npm run dist` 后设置 `BAOZHANG_PACKAGED=1` 再运行 `npm run smoke` | 测试生成的 `release/win-unpacked/随手报账.exe`；不等于逐台设备验收，也不执行 Setup 安装器的安装/卸载 |
| 文档/规则 | 核对源码事实、路径、链接、命令、文档一致性及修改范围 | 文档正确性；不需要因此全量下载工具链和重建两端 |

- Android 工具链当前为 JDK 17、Gradle 8.13、AGP 8.13.2、SDK/Build Tools 36/36.0.0；桌面 CI 使用 Node.js 22，具体库版本以 `desktop/package.json` 为准。
- `Build-Windows.ps1` 构建的是 Android APK，不是 Windows EXE；`-CheckOnly` 只检查部分本地工具是否存在。完整脚本会下载工具、处理 SDK 许可和签名，不应作为普通语法检查执行。
- 当前本地 Android 构建脚本执行 Java 测试、lint、打包、签名和 ZIP 对齐；解析测试及 Python ELF 检查需另跑，Android CI 中有这些步骤。仓库未提供 Gradle wrapper，不要编造 `gradlew` 命令。
- 桌面首次 `npm install` 会执行 `prepare` 下载英文/简中 OCR 模型；`npm run build` 生成前端包及 PDF.js 资源。源码包可能不含 `node_modules/`、模型、vendor 或发布产物。
- 涉及金额/导出/恢复的改动应增加针对行为的回归验证，例如拒绝未确认导出、边界日期、跨类别、分币合计、页码、篡改包和失败不改变已有数据。纯说明/样式微调采用相称的检查。
- `verification/` 和 `desktop/verification/` 是相应测试生成的证据目录；缺失时不能声称已查看历史截图。
- README 中的构建运行链接、哈希和“已通过”属于历史记录；本次报告只写实际执行的命令和结果。Android 真机/模拟器验收未在当前说明中完成，浏览器演示不能替代设备相机、文件选择器、OCR、草稿、存储、分享和导出测试。

## 7. 签名、产物与交付

- Android 覆盖更新必须复用原签名密钥；缺少原密钥时先确认构建目的和更新策略，不能静默生成不同密钥并声称可覆盖更新。
- `.tools/personal-release.p12`、`.tools/signing.properties`、私下签名备份、密码和 Secrets 不得提交或输出。Android CI 使用 `ANDROID_KEYSTORE_BASE64` 与 `ANDROID_KEYSTORE_PASSWORD`；`ci/signing-recovery-public.pem` 是公开恢复公钥。
- `tools/seal-signing.cjs` 生成加密恢复包，不替代原签名备份；不要改动恢复公钥或私密交付方式而不确认接收方。
- 发布需核对版本号、文件名、工作流引用、真实产物哈希和相关说明；不得复制旧哈希作为新产物的证据。
- 工具链、依赖目录、生成资源、票据数据、截图、APK/EXE、备份和密钥只在任务确有需要时生成或交付；即使未被 `.gitignore` 覆盖，也不能自动提交。
- 不自动执行 Git 提交、推送、发布或外部消息发送；依用户授权和环境权限办理。

## 8. 沟通与委派

用中文说明已确认的需求、关键发现、待解决歧义和验证边界。结论应有源码、测试或实际操作依据，区分当前实现、用户目标和建议。

主代理负责需求澄清、实现或委派、集成与最终验证。默认不使用子代理；复杂任务确有收益时可按需使用，规则详见 [DELEGATION.md](DELEGATION.md)。没有必要委派时主代理直接完成任务。


归档与回收站：PDF/Excel 成功生成后可选择为本次导出的发票增加归档标记；日常列表、再次导出和餐补累计仍包含归档发票。两端有“归档与回收站”入口，可取消归档。从归档区删除会进入回收站。安卓的“全部票据 → 批量管理”也可移入回收站，按费用年月和类别筛选。安卓未归档票据的普通详情删除和 Windows 工作台删除仍为永久删除。回收站保留删除时间，30 × 24 小时内可恢复到原状态；期限不因重启或恢复备份而重新开始。到期后在启动或运行期间（约每分钟检查）清理信息和没有被其他记录引用的本机原件；程序关闭时不会执行清理，已导出的文件及独立备份不受影响。安卓数据库从 v1 非破坏升级到 v2；旧记录默认未归档。回收站记录不参与日常列表、导出及餐补统计。


市内交通按每个自然月 £150 累计（只统计英镑发票，设置选欧元或人民币时不显示）：已归档发票仍计入，待核对及回收站发票不计入。日历、编辑预览、确认保存及导出显示全月额度与超额提示；超额只提示，仍可保存和导出。部分日期或部分勾选不会按比例缩小月额度，也不会只统计选中发票。市内交通 PDF/Excel 文件名例：`2026年10月_市内交通报账_发票合集.pdf` / `_明细汇总.xlsx`；跨月使用 `2026年10月至11月`，跨年使用 `2026年12月至2027年1月`，月份根据导出界面选择的日期范围决定，文件名不写日。其他类别继续使用起止日期；Excel 内仍保留实际发票日期及所选导出范围。

## 2026-12-29 多页 PDF 拆分

- 用户要求：一份 PDF 含多张票据图片时，逐张识别、逐张确认。两端导入 2–200 页的 PDF 都先显示每页缩略图，默认每页一张；勾选“接上一页”把相邻页合成一张，也可以选整份一张。应用不自行判断哪几页属于同一张。
- 拆分参数是每张票据的连续页数（如 `[1,1,2]`），总和必须等于总页数，原生侧/服务侧重新校验，不允许丢页。
- Windows：`service.cjs` 的 `splitPdf` 用 pdf-lib 无损复制页面，全部写入并提交后才删除合并的原件；失败时保持原记录。输出不含时间戳，同一页的 SHA-256 稳定，再次拆分同一份 PDF 会跳过已有页。编辑页可对未确认的多页 PDF 再次“拆分 PDF”。
- Android：等待选择时草稿带 `needsSplit`，PDF 留在 `batchPending` 首位，重启后继续询问。拆分只记录页码，不重新编码。删除附件前必须用 `referenced` 检查已存票据、当前草稿和待处理队列；预览、OCR、导出一律经 `Documents.pageRange` 取页。`PdfSplit.hash` 由文件哈希和页码得到，用于重复提示。
- 拆出的单页与照片一样运行 PP-OCR 精细识别，但不保存裁剪，导出保留整页。
- 没有年份的日期（如外卖单 `December 4, 1:47 PM`）只作为候选，不自动填写。

## 2026-10-11 交互与发布约束

- 安卓批量导入：每个文件独立成票据；轮到多页 PDF 时先询问按页拆分还是整份一张（见下条）。保存或放弃当前张后进入下一张；关闭/重启保留未处理队列。追加附件仍用于同一张发票。复制失败要明确报告，识别失败保留原件供手工填写。
- 安卓原件在 WebView 内预览，图片和 PDF 支持旋转、缩放及分页，右上角/返回键关闭。查看旋转不改原件；查看和关闭不能重建表单并丢失用户输入。原件路由严格限制本机 documents 名称与页码。
- Windows 支持窗口任意位置拖入实际文件或含原件字节的虚拟图片；来源只传链接时不能擅自联网获取。提供用户主动触发的微信图片粘贴入口，输入框正常粘贴文本。Electron 44 使用异步 ClipboardItem API，不能调用已删除的 readImage/writeImage。
- Defender 本机扫描只说明对应文件在该机器上的扫描结果，不能承诺接收者浏览器或云查杀不会拦截。未知来源安装提示是 Android 系统要求。不能以关闭安全防护、增加排除项、移除下载标记或伪造受信任证书作为修复。
- Windows 应用资源编辑不是代码签名；当前没有受信任 Authenticode 证书。EXE 与 ZIP 均交付文件哈希；必要时由用户授权后将具体文件提交 Microsoft 复核。签名材料、凭据和发票不得混入软件发布包。
- 2026-11-07 起 Windows 发布 NSIS 安装版 `BaoZhang-Desktop-Setup-<版本>.exe`（`perMachine:false`，不提权，卸载保留数据）与 ZIP，ZIP 为推荐下载；不再发布 portable EXE：它每次启动静默解压约 600 MB / 7100 个文件到 `%TEMP%`，无任何窗口，并有过临时目录冲突问题（见 `docs/history/release-testing-0.2.4.md`），也是用户报告被拦截/打不开的文件。下载、校验与安全提示说明以 [docs/windows-download.md](docs/windows-download.md) 为准，发布说明须写明安装版文件名和 `Get-FileHash` 校验方法（`publish-release.ps1` 会检查）。
