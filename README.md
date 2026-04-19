# JavaScript Readability Web Summary Demo

## 简介

这个 Demo 演示如何把 `@mozilla/readability` 做成一个网页版摘要工具。

用户在页面里输入一个文章 URL，后端先抓取网页，再用 Readability 提取正文，最后再用一个不依赖大模型的抽取式算法生成摘要句。

## 快速开始

### 环境要求

- Node.js 20+
- pnpm 9+

### 运行

```bash
cd /Users/peng.li/workspace/freewind-demos/javascript-readability-web-summary-demo
pnpm install
pnpm dev
```

默认会同时启动：

- 前端 Vite：`http://localhost:5173`
- 后端 API：`http://localhost:8787`

## 概念讲解

### 第一部分：Readability 负责正文提取

后端核心代码在 [server/index.ts](/Users/peng.li/workspace/freewind-demos/javascript-readability-web-summary-demo/server/index.ts:1)：

```ts
const dom = new JSDOM(html, { url })
const article = new Readability(dom.window.document.cloneNode(true) as Document, {
  charThreshold: 200,
  keepClasses: false,
}).parse()
```

这里做了三件事：

1. 把抓回来的 HTML 交给 `JSDOM`
2. 用 `Readability` 对 DOM 做 Reader Mode 风格的正文提取
3. 拿到 `title`、`excerpt`、`textContent` 等字段

这样比直接拿整页 HTML 去做摘要稳定得多，因为导航、侧边栏、推荐阅读会先被尽量去掉。

### 第二部分：摘要算法是传统句子打分

这个 Demo 没有调用任何大模型。

摘要逻辑仍然在 [server/index.ts](/Users/peng.li/workspace/freewind-demos/javascript-readability-web-summary-demo/server/index.ts:1)：

```ts
function summarizeText(text: string, sentenceCount: number): string[] {
  const sentences = splitSentences(text)
  const wordFreq = buildWordFrequency(text)

  return sentences
    .map((sentence, index) => ({
      index,
      sentence,
      score: scoreSentence(sentence, wordFreq),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, sentenceCount)
    .sort((a, b) => a.index - b.index)
    .map((item) => item.sentence)
}
```

思路很朴素：

- 先切句
- 再统计词频
- 根据句子里出现的重要词给句子打分
- 选出得分最高的几句
- 最后按原文顺序重新排列

这类方法的优点是快、可解释、不依赖模型服务。

## 完整示例

前端入口在 [src/main.ts](/Users/peng.li/workspace/freewind-demos/javascript-readability-web-summary-demo/src/main.ts:1)，会把 URL 发给后端：

```ts
const response = await fetch('/api/summarize', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({ url }),
})
```

后端返回的数据结构包含：

- 标题
- 站点名
- 作者
- 发布时间
- 摘要句数组
- 正文全文

页面会把这些内容拆成几块展示，方便你比较“正文提取效果”和“摘要结果”。

## 注意事项

- `Readability` 更适合文章页，不适合商品页、论坛长楼层、复杂单页应用
- 某些网站会拦截抓取请求，需要你换一个公开可访问的 URL
- 如果目标页面正文主要依赖浏览器执行脚本，这个 demo 可能无法抓到完整内容

## 中文完整讲解

这个 demo 的重点不是“生成像人写的一段流畅摘要”，而是演示一条非常实用的工程链路：

先用 `Readability` 把网页里真正的正文找出来，再对正文做传统摘要。

为什么这样做很重要？因为网页原始 HTML 里噪音很多。直接对整页文本做摘要，往往会把导航菜单、相关推荐、版权信息也算进去。Readability 的价值就在这里，它先帮你做了一次“网页去噪”。

然后这个 demo 又补了一层抽取式摘要。抽取式摘要的意思不是自己编写新句子，而是从原文里挑出最有代表性的几句。这样做虽然没有大模型那么自然，但速度快，而且结果更可控。

如果你后面要把网页送给大模型做进一步理解，这个 demo 很适合放在前面当“预处理器”：

1. 网页先抓回来
2. 用 Readability 提取正文
3. 用传统算法做一个短摘要
4. 把“正文 + 摘要 + 元数据”一起送给模型

这样通常比直接把网页 HTML 扔给模型更稳。
