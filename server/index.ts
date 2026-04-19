import express from 'express'
import { Readability } from '@mozilla/readability'
import { JSDOM } from 'jsdom'

const app = express()
const port = Number(process.env.PORT ?? 8787)

app.use(express.json({ limit: '1mb' }))

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, tool: 'Mozilla Readability' })
})

app.post('/api/summarize', async (req, res) => {
  try {
    const url = normalizeUrl(req.body?.url)
    const maxSummaryLength = normalizeSummaryLength(req.body?.maxSummaryLength)
    const html = await fetchHtml(url)
    const dom = new JSDOM(html, { url })
    const article = new Readability(dom.window.document.cloneNode(true) as Document, {
      charThreshold: 200,
      keepClasses: false,
    }).parse()

    if (!article?.textContent || article.textContent.trim().length < 180) {
      res.status(422).json({
        error: 'Readability 没有提取出足够的正文。这个页面可能不是文章页，或者内容主要靠前端脚本渲染。',
      })
      return
    }

    const roughText = compactWhitespace(dom.window.document.body?.textContent ?? '')
    const text = compactWhitespace(article.textContent)
    const summary = limitSummaryLength(summarizeText(text, 4), maxSummaryLength)
    const articleObject = {
      title: article.title || '',
      byline: article.byline || '',
      siteName: article.siteName || '',
      excerpt: article.excerpt || '',
      publishedTime: article.publishedTime || '',
      length: article.length || 0,
      textContent: text,
      content: article.content || '',
    }
    const highlights = buildHighlights(text, 3)

    res.json({
      tool: 'Mozilla Readability',
      title: article.title || 'Untitled article',
      siteName: article.siteName || new URL(url).hostname,
      byline: article.byline || '',
      excerpt: article.excerpt || '',
      publishedTime: article.publishedTime || '',
      rawText: html,
      cleanedText: JSON.stringify(articleObject, null, 2),
      summary,
      highlights,
      text,
      pipeline: [
        {
          step: '1. 原始抓取',
          core: 'Node fetch + JSDOM',
          helper: '无额外正文算法',
          detail: '先把网页 HTML 抓回来，再粗略拿到整页文本。这个阶段还没做正文识别，所以噪音很多。',
          output: '产出：整页粗文本，主要用于和后面的去噪结果做对比。',
          focus: false,
        },
        {
          step: '2. 去噪 / 正文提取',
          core: 'Mozilla Readability',
          helper: 'JSDOM 提供 DOM 环境',
          detail: '这个 demo 的核心能力在这一步。Readability 会把导航、推荐阅读、页脚等尽量剥离，只保留文章正文。',
          output: '产出：可读性更高的正文文本，这是当前 demo 最值得看的部分。',
          focus: true,
        },
        {
          step: '3. 摘要',
          core: '项目内置词频句子打分',
          helper: '无第三方摘要库',
          detail: 'Readability 只负责抽正文，不负责摘要，所以这里用项目里自己写的传统抽取式摘要器补上最后一步。',
          output: '产出：从正文里挑出的 4 句摘要。',
          focus: false,
        },
      ],
      stats: {
        originalLength: html.length,
        extractedCharacters: text.length,
        sentencesUsed: summary.length,
      },
      sizes: {
        rawText: measureText(html),
        cleanedText: measureText(JSON.stringify(articleObject, null, 2)),
        summaryText: measureText(summary.join('\n\n')),
      },
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    res.status(400).json({ error: message })
  }
})

app.listen(port, () => {
  console.log(`Readability demo server listening on http://localhost:${port}`)
})

async function fetchHtml(url: string): Promise<string> {
  const response = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml',
    },
    redirect: 'follow',
  })

  if (!response.ok) {
    throw new Error(`抓取失败: ${response.status} ${response.statusText}`)
  }

  return await response.text()
}

function normalizeUrl(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error('请先输入网页 URL。')
  }

  const raw = value.trim()
  const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
  const url = new URL(candidate)

  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('只支持 http 或 https URL。')
  }

  return url.toString()
}

function compactWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function normalizeSummaryLength(value: unknown): number {
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number)) {
    return 0
  }
  return Math.floor(number)
}

function limitSummaryLength(summary: string[], maxLength: number): string[] {
  const joined = summary.join('\n\n').trim()
  if (maxLength <= 0) {
    return summary
  }
  if (joined.length <= maxLength) {
    return summary
  }
  const truncated = joined.slice(0, maxLength).trim()
  return [truncated]
}

function measureText(text: string): { characters: number; bytes: number } {
  return {
    characters: text.length,
    bytes: Buffer.byteLength(text, 'utf8'),
  }
}

function summarizeText(text: string, sentenceCount: number): string[] {
  const sentences = splitSentences(text)

  if (sentences.length <= sentenceCount) {
    return sentences
  }

  const wordFreq = buildWordFrequency(text)
  const scored = sentences.map((sentence, index) => ({
    index,
    sentence,
    score: scoreSentence(sentence, wordFreq),
  }))

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, sentenceCount)
    .sort((a, b) => a.index - b.index)
    .map((item) => item.sentence)
}

function buildHighlights(text: string, count: number): string[] {
  const sentences = splitSentences(text)
  return sentences.filter((sentence) => sentence.length > 30).slice(0, count)
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[。！？.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 20)
}

function buildWordFrequency(text: string): Map<string, number> {
  const frequencies = new Map<string, number>()
  const words = text
    .toLowerCase()
    .match(/[a-z0-9\u4e00-\u9fa5]{2,}/g)

  for (const word of words ?? []) {
    if (STOPWORDS.has(word)) {
      continue
    }
    frequencies.set(word, (frequencies.get(word) ?? 0) + 1)
  }

  return frequencies
}

function scoreSentence(sentence: string, wordFreq: Map<string, number>): number {
  const words = sentence.toLowerCase().match(/[a-z0-9\u4e00-\u9fa5]{2,}/g) ?? []
  if (!words.length) {
    return 0
  }

  let score = 0
  for (const word of words) {
    if (!STOPWORDS.has(word)) {
      score += wordFreq.get(word) ?? 0
    }
  }

  return score / words.length
}

const STOPWORDS = new Set([
  'the',
  'and',
  'that',
  'this',
  'with',
  'from',
  'have',
  'will',
  'their',
  'about',
  'into',
  'they',
  'them',
  'were',
  'been',
  '一个',
  '一种',
  '我们',
  '你们',
  '他们',
  '这个',
  '那个',
  '以及',
  '但是',
  '如果',
  '因为',
  '所以',
  '进行',
  '可以',
  '没有',
  '不是',
  '自己',
  '已经',
])
