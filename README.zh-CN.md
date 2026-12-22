# GraphRAG Inspector

[English](README.md) | [한국어](README.ko.md) | **简体中文**

### 看清你的 GraphRAG 回答到底依据了什么。

点击任意一条引用，就能看到它对应的记录、送进 prompt 的原文，以及模型拿到了却没有使用的证据。全部在一个浏览器标签页里完成：没有服务器，不用安装，数据不会上传到任何地方。

**[▶ 打开在线演示](https://workdd.github.io/graphrag-inspector/)**，不需要 API key。示例数据自带一次已录制的运行，从回答到证据的完整路径只需一次点击。

[![ci](https://github.com/workdd/graphrag-inspector/actions/workflows/ci.yml/badge.svg)](https://github.com/workdd/graphrag-inspector/actions/workflows/ci.yml)
[![在线演示](https://img.shields.io/badge/demo-live-1f6feb)](https://workdd.github.io/graphrag-inspector/)
[![MIT 许可证](https://img.shields.io/badge/license-MIT-black)](LICENSE)
[![在浏览器中运行](https://img.shields.io/badge/backend-none-black)](#试用)
[![GraphRAG 0.3 到 3.x](https://img.shields.io/badge/GraphRAG-0.3%20to%203.x-black)](docs/formats.md)

![先把示例图谱画成 29 个社区云，然后是在线演示中的已保存运行：点开回答里的一条引用，证据图旁边打开它对应的记录和送进模型的原文，然后列出检索到的记录及其分数，无论是否被引用](docs/screenshots/ask.gif)

- **每条引用都是一个按钮。** 点开就是它指向的记录，以及送进 prompt 的原文。
- **模型忽略的证据也留在屏幕上。** 检索到的记录不论是否被引用，都连同分数一起列出。
- **50,000 个实体 0.56 秒打开**，在浏览器标签页里，无需服务器（[测量记录](bench/browser.md)）。
- **索引自己指出问题。** Health 指出缺陷，Centrality 找出图谱依赖的关键记录，Shape checks 找出数据几乎都遵守的规则。
- **任何图谱都能打开。** GraphRAG 0.3 到 3.x、节点和边 CSV，或 Apache AGE 导出。

[Microsoft GraphRAG](https://github.com/microsoft/graphrag) 索引只是图谱的一种来源。节点表加边表也可以，除了社区报告、原文和向量之外，两者的功能完全相同：schema 从数据行中统计得出，如果图谱本身没有社区，就在这里计算。

> 界面目前提供英文和韩文。下文中加粗的界面名称（如 **Health**、**Ask**）保留英文原文，方便与界面对照。

## 要解决的问题

用 GraphRAG 建索引很贵。它要用模型读完每一篇文档，抽取实体和关系，做消歧，聚类成社区，再为每个社区写摘要。中等规模的语料就意味着成千上万次模型调用和一笔实实在在的费用。

最后得到的是一个装满 Parquet 文件的文件夹和一个向量库。你可以查询它、读回答，却看不到索引长什么样、社区有没有意义、一个问题实际检索到了哪些记录、回答为什么漏掉了某些内容。回答出错时，通常的做法是在 Python 脚本里加 print，然后重新建索引。

```
graphrag index  ──►  output/*.parquet  ──►  你的应用
                            │                      │
                            ▼                      │ 回答错了，
                     本工具，在浏览器中  ◄──────────┘ 或者没人敢信
                            │
   这个索引值得在上面开发吗？  |  这个问题实际检索到了什么？
   模型忽略了什么？  |  到底有什么离开了我的机器？
```

## 适用场景

| 当你需要 | 打开 |
| --- | --- |
| 判断一个索引是否值得在上面继续开发 | **Health**。直接指出哪里有问题，而不是把数字丢给你自己解读；每条发现都说明它会影响哪种检索、上游该改什么。 |
| 弄清回答为什么错，或向评审证明回答有据可查 | **Ask**。哪些记录被排序、哪些进入了 prompt、预算裁掉了什么、模型在拿到的全部内容里引用了哪些。每条引用都能打开它指向的记录。 |
| 回答"到底有什么数据离开了本机"这个隐私问题 | **Ask** → **Show the prompt sent to the model**。发送的原始消息，以及用红色标出离开浏览器的调用的运行流程图。 |
| 接手别人建好的图谱 | 先看 **Types**。实体类型以及它们之间实际存在的关系，是从数据行统计出来的，而不是声明的。 |
| 找出图谱依赖的关键记录 | **Centrality**。在浏览器中为每条记录计算 PageRank、介数、度、调和接近度和聚类系数，排名表可以导出为 CSV。记录超过 2,000 条时，介数和接近度用 256 个采样起点估算，并在屏幕上注明是估算。 |
| 检查数据是否遵守本体应当声明的规则 | **Shape checks**。把某个类型中大多数记录已经遵守的规则，按 SHACL `minCount 1` 或 `maxCount 1` 的形式提出来，并优先列出违反规则的记录。同时检查重复记录的关系、指向自身的记录、被多种类型对共用的关系名，以及没有类型的记录。 |

它是查看器和调试器，不是服务层。你的应用照常调用 `graphrag query`；当你想看清这个查询依据的是什么时，再来这里。

## 为什么不用普通的图可视化工具

图可视化工具画的是你的节点。这个工具画的是图谱实际的组织方式，并展示检索是怎么使用它的。

- **先看社区，而不是一团乱麻。** 图谱打开时先显示它自己的 schema 和社区层级。如果原始数据没有社区，就在这里计算。
- **回答可以核查。** 每条引用都是一个按钮，点开就是它指向的记录，以及送进 prompt 的原文。检索到但*没有*被引用的记录也留在屏幕上，模型忽略了什么和用了什么一样清楚。
- **原地查看记录。** 选中一条记录，不用切换标签页，就会在侧栏打开它的邻居图。点 **View larger** 可以把同一张图放大到全屏。
- **整个流程都在屏幕上。** 检索、token 预算、每次模型调用的实测毫秒数，以及 prompt 原文。Local 和 Global 两种检索都有。
- **无需部署任何东西。** 一个文件夹加一个浏览器标签页。官方的 `unified-search-app` 需要 Python、Streamlit 和固定版本的 GraphRAG。

#### 与其他工具的对比

| | [GraphRAG Visualizer](https://github.com/noworneverev/graphrag-visualizer) | [unified-search-app](https://github.com/microsoft/graphrag/tree/main/unified-search-app) | **GraphRAG Inspector** |
| --- | --- | --- | --- |
| 安装 | 浏览器，无需安装 | clone GraphRAG 仓库，Python 3.11，uv | **浏览器，无需安装** |
| 提问 | 需要另外运行 `graphrag-api` 服务 | 在应用内 | **在浏览器内，任何兼容 OpenAI 的端点** |
| 从回答追溯到证据 | README 中未提及 | 回答旁列出引用 | **每条引用都能打开记录和 prompt 原文，检索到但被忽略的证据也会保留** |
| 查看索引 | 2D、3D 图谱，数据表 | 社区报告列表 | **健康诊断，中心性，关系规则** |

以上对比依据各项目自己的 README。如果某个工具其实具备这里标为缺失的功能，欢迎提 issue 或 PR 修正此表。

状态：0.5，alpha。目前是个人项目。后续计划见 [docs/ROADMAP.md](docs/ROADMAP.md)，已知缺失的功能见[未关闭的 issue](https://github.com/workdd/graphrag-inspector/issues)。

![示例索引的 Health 视图：先是统计数字，然后是四条发现，每条都说明测量了什么、影响哪种检索、应该改什么](docs/screenshots/health-sample.png)

![Ask 标签页：询问移除某个队列会影响什么，回答中的行内引用可以追溯到实体、关系、报告和声明](docs/screenshots/ask-sample.png)

![反向阅读同一个回答：证据图中被引用的记录用红框标出，选中的记录在旁边打开并显示送进 prompt 的原文，检索到的记录连同分数列在下方](docs/screenshots/ask-evidence-sample.png)

更多截图以及每个视图的说明：[docs/features.md](docs/features.md)（英文）。

## 试用

```sh
npm install
npm run dev          # http://127.0.0.1:5173
```

点击 **Open the sample dataset**，或者把 GraphRAG 的 `output/` 文件夹拖到页面上。在线演示首次访问时会直接打开示例数据：https://workdd.github.io/graphrag-inspector/

如果要日常使用自己的图谱，把文件放到 `local-data/<名称>/` 下（Git 会忽略它，只由开发服务器提供），然后打开 `?data=./data/<名称>`。任何通过 HTTP 提供的文件夹都可以这样用。构建产物、独立服务器和 Docker 镜像见 [docs/formats.md](docs/formats.md)。

## 支持的输入

| 输入 | 需要 |
| --- | --- |
| **GraphRAG 输出**，0.3 到 3.x | `entities.parquet` 和 `relationships.parquet`。社区、报告、文本单元、文档和声明，有哪个就用哪个。3.x 已用 3.0.1、3.0.9、3.1.2、3.2.0 和 3.3.0 实际生成的输出测试。 |
| **普通图谱** | `nodes.csv` 和 `edges.csv`，或者只有边表，两端自动作为节点。列名按常见命名猜测，并会告诉你猜成了什么。 |
| **Apache AGE 导出** | 与 GraphRAG 输出相同的结构。 |

没有社区时，在这里算出社区之前只能使用实体列表和邻居图。Local 检索和嵌入空间需要实体向量；Ask 标签页可以通过你配置的模型服务生成，也可以用 `tools/embed_index` 写入文件。

所有文件名、版本差异和层级编号规则：[docs/formats.md](docs/formats.md)。

规模：50,000 个实体、202,979 条关系 561 毫秒打开，2.5 秒找出社区，每个视图都在 5 秒内绘制完成，内存峰值 386 MB。唯一的例外是要求每条记录一个节点（**Show: all of the data** 加 **Arrange: free**），超过约一千个实体时无法完成。完整表格见 [bench/browser.md](bench/browser.md)，用 [bench/](bench/README.md) 可以重新生成。

## 提问

**Ask** 标签页基于当前打开的图谱回答问题，使用你自己配置的模型服务。它沿用 GraphRAG 的两种检索方式。**选择和预算分配是本项目自己的实现，所以这里的回答不保证与同一索引上 `graphrag query` 的结果一致**，两者差异的影响见 [issue #12](https://github.com/workdd/graphrag-inspector/issues/12)。

- **Local** 把问题向量化，按余弦相似度给实体排序，再把这些起点实体、它们之间的关系、所属社区的报告、原文片段和声明装进 token 预算。
- **Global** 按窗口读取社区报告，让模型为每个窗口给出带分数的要点，再调用一次生成回答。不使用向量，GraphRAG 的 Global 检索也是这样做的。

任何兼容 OpenAI 的端点都可以。key 只保存在浏览器的本地存储中，不会写进保存的运行记录，也不会出现在日志里。

返回的回答是用来核查的，而不是直接相信的：每条引用都能打开对应记录；证据图在发送的内容中标出被引用的部分；检索到但被忽略的记录连同分数保留在列表中；Global 检索会标出因字段长度限制被截断的报告，以及没有进入最终调用的报告（两者都不可能出现在回答里）；**Save this run** 会写出一个追踪文件，同事不需要任何 key 就能打开。完整说明见 [docs/search.md](docs/search.md)（英文）。

## 开发

```sh
npm run typecheck
npm test             # vitest：加载器、层级、指标、地图模型、证据、检索
npm run e2e          # 针对生产构建运行 Playwright
npm run build        # vite build，然后运行 scripts/check-dist.mjs
npm run hooks        # 每个 clone 安装一次 pre-push 检查
```

有两道检查防止私有数据和凭据被公开。`scripts/check-sensitive.sh` 在每次 push 前运行，拒绝 `public/samples/` 以外的数据文件、环境变量文件，以及只会出现在私有导出中的标识符；`scripts/check-dist.mjs` 会让包含示例以外数据、或内联了环境变量中 API key 的构建失败。真实图谱放在 `local-data/`，Git 会忽略它，构建也不会复制它。

离线工具在 [tools/](tools/README.md)：实体向量生成、Apache AGE 导出、Leiden 重新聚类、社区摘要和划分对比。

工作流程见 [CONTRIBUTING.md](CONTRIBUTING.md)，版本记录见 [CHANGELOG.md](CHANGELOG.md)。

## 欢迎参与

**欢迎 issue 和 PR，也欢迎介于两者之间的任何反馈。** 一张看起来不对的图谱截图、一个加载不了的 GraphRAG 版本、一句读起来别扭的界面文字都可以。报告问题时不需要附带修复，也不需要确定它是 bug。

issue、PR、commit 和 review 使用英文或韩文均可。[good first issue](https://github.com/workdd/graphrag-inspector/labels/good%20first%20issue) 标签特意控制在较小的范围。

目前最有帮助的是：**无法加载或加载错误的图谱**（生成它的 GraphRAG 版本比堆栈信息更有用，请不要附上真实索引，哪些内容不能附上见 [SECURITY.md](SECURITY.md)）；**Health 的发现对你的图谱是否成立**（阈值及其取值理由写在 `src/core/metrics/diagnosis.ts` 中）；以及**界面中任何表达不好的地方**。

## 许可证

MIT。本项目最初 fork 自 [GraphRAG Visualizer](https://github.com/noworneverev/graphrag-visualizer)，见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。fork 来的代码保留在 `legacy-prototype` 分支，当前应用没有使用。
