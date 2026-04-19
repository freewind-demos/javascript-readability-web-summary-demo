import './style.css'

type SummaryResponse = {
  tool: string
  title: string
  siteName: string
  byline: string
  excerpt: string
  publishedTime: string
  rawText: string
  cleanedText: string
  summary: string[]
  highlights: string[]
  text: string
  pipeline: Array<{
    step: string
    core: string
    helper: string
    detail: string
    output: string
    focus: boolean
  }>
  stats: {
    originalLength: number
    extractedCharacters: number
    sentencesUsed: number
  }
  sizes: {
    rawText: { characters: number; bytes: number }
    cleanedText: { characters: number; bytes: number }
    summaryText: { characters: number; bytes: number }
  }
}

const app = document.querySelector<HTMLDivElement>('#app')

if (!app) {
  throw new Error('App root not found')
}

app.innerHTML = `
  <main class="page-shell">
    <section class="hero-panel">
      <div class="hero-copy">
        <p class="eyebrow">Mozilla Readability Demo</p>
        <h1>Reader Mode + 传统抽取式摘要</h1>
        <p class="lead">
          输入文章 URL，后端会先用 Readability 提取正文，再用基于词频的句子打分生成摘要。
        </p>
      </div>
      <div class="hero-card">
        <p>适合看什么</p>
        <ul>
          <li>新闻文章</li>
          <li>博客教程</li>
          <li>专栏长文</li>
        </ul>
      </div>
    </section>

    <section class="workspace">
      <form id="summary-form" class="summary-form">
        <label class="field-label" for="url-input">网页 URL</label>
        <div class="field-row">
          <input
            id="url-input"
            name="url"
            type="url"
            placeholder="https://example.com/article"
            value="https://github.com/joewongjc/type4me"
            required
          />
          <input
            id="summary-limit-input"
            name="summaryLimit"
            type="number"
            step="20"
            value=""
            title="最大摘要长度（字符数）"
            aria-label="最大摘要长度（字符数）"
            placeholder="不限"
          />
          <button id="submit-button" type="submit">摘要</button>
        </div>
        <p class="helper-text">
          右侧数字是最大摘要长度，单位是字符。页面主体如果是客户端渲染，可能提取不到足够正文。
        </p>
      </form>

      <section class="status-panel" id="status-panel">等待输入 URL。</section>

      <section id="result-panel" class="result-panel hidden">
        <header class="result-header">
          <div>
            <p id="result-tool" class="result-tool"></p>
            <h2 id="result-title"></h2>
          </div>
          <p id="result-meta" class="result-meta"></p>
        </header>

        <section id="pipeline-flow" class="pipeline-flow"></section>
      </section>
    </section>
  </main>
`

const form = document.querySelector<HTMLFormElement>('#summary-form')!
const urlInput = document.querySelector<HTMLInputElement>('#url-input')!
const summaryLimitInput = document.querySelector<HTMLInputElement>('#summary-limit-input')!
const submitButton = document.querySelector<HTMLButtonElement>('#submit-button')!
const statusPanel = document.querySelector<HTMLElement>('#status-panel')!
const resultPanel = document.querySelector<HTMLElement>('#result-panel')!

form.addEventListener('submit', async (event) => {
  event.preventDefault()
  await runSummary(urlInput.value, Number(summaryLimitInput.value || 0))
})

async function runSummary(url: string, maxSummaryLength: number): Promise<void> {
  setLoading(true)
  statusPanel.textContent = '正在抓取网页并调用 Readability 提取正文...'

  try {
    const response = await fetch('/api/summarize', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ url, maxSummaryLength }),
    })

    const payload = await parseApiResponse(response)

    if (!response.ok) {
      throw new Error(readableError(payload.error ?? payload.detail ?? '摘要失败'))
    }

    renderResult(payload as SummaryResponse)
    statusPanel.textContent = '摘要完成。'
  } catch (error) {
    resultPanel.classList.add('hidden')
    statusPanel.textContent =
      error instanceof Error ? `出错了：${error.message}` : '出错了：未知错误'
  } finally {
    setLoading(false)
  }
}

function renderResult(payload: SummaryResponse): void {
  resultPanel.classList.remove('hidden')

  setText('#result-tool', payload.tool)
  setText('#result-title', payload.title)
  setText(
    '#result-meta',
    [payload.siteName, payload.byline, payload.publishedTime].filter(Boolean).join(' / ') ||
      '没有额外元信息',
  )
  renderPipeline(payload)
}

function setText(selector: string, value: string): void {
  const element = document.querySelector<HTMLElement>(selector)!
  element.textContent = value
}

function setLoading(loading: boolean): void {
  submitButton.disabled = loading
  submitButton.textContent = loading ? '处理中...' : '摘要'
}

async function parseApiResponse(response: Response): Promise<any> {
  const contentType = response.headers.get('content-type') || ''
  if (contentType.includes('application/json')) {
    return await response.json()
  }
  const text = await response.text()
  return { error: text || `HTTP ${response.status}` }
}

function readableError(value: unknown): string {
  if (typeof value === 'string') {
    return value
  }
  if (Array.isArray(value)) {
    return value.map((item) => readableError(item)).join('; ')
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    if (typeof record.msg === 'string') {
      return record.msg
    }
    return JSON.stringify(value)
  }
  return '摘要失败'
}

function renderPipeline(payload: SummaryResponse): void {
  const root = document.querySelector<HTMLElement>('#pipeline-flow')!
  const stepOutputs = [
    payload.rawText,
    payload.cleanedText,
    payload.summary.join('\n\n'),
  ]
  const stepTitles = ['原始抓取', '去噪 / 正文提取', '最终摘要']

  root.innerHTML = payload.pipeline
    .map((stage, index) => {
      const open = stage.focus ? 'open' : ''
      const emphasis = ''
      const body = escapeHtml(stepOutputs[index] ?? '')
      return `
        <details class="flow-step${emphasis}" ${open}>
          <summary>
            <span class="flow-step-tag">${stage.step}</span>
            <span class="flow-step-title">${stepTitles[index]}</span>
            <span class="flow-step-hint">${formatSize(getStepSize(payload, index))}</span>
          </summary>
          <div class="flow-step-body">
            ${
              index === 2
                ? `<pre class="summary-output">${escapeHtml(payload.summary.join('\n\n'))}</pre>`
                : `<textarea readonly>${body}</textarea>`
            }
          </div>
        </details>
      `
    })
    .join('')
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

function getStepSize(payload: SummaryResponse, index: number): { characters: number; bytes: number } {
  if (index === 0) return payload.sizes.rawText
  if (index === 1) return payload.sizes.cleanedText
  return payload.sizes.summaryText
}

function formatSize(size: { characters: number; bytes: number }): string {
  const kb = (size.bytes / 1024).toFixed(1)
  return `大小：${size.characters} chars / ${size.bytes} Bytes / ${kb} KB`
}
